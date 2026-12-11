import { useCallback, useEffect, useRef, useState } from 'react';
import axios from 'axios';
import api from '../api/client';

function formatClock(date) {
  return date.toLocaleTimeString('tr-TR', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export default function useReportPreview({
  enabled,
  datasourceId,
  chartType,
  queryConfig,
  debounceMs = 250,
}) {
  const [previewData, setPreviewData] = useState(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState('');
  const [lastUpdatedAt, setLastUpdatedAt] = useState('');
  const [isStale, setIsStale] = useState(false);

  const requestIdRef = useRef(0);
  const abortControllerRef = useRef(null);
  const debounceTimerRef = useRef(null);
  const hasDataRef = useRef(false);

  // queryConfig içeriği değiştiğinde tetiklemek için kararlı anahtar
  const configSignature = enabled && queryConfig ? JSON.stringify(queryConfig) : '';

  const cancelPending = useCallback(() => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
  }, []);

  const executePreview = useCallback(
    async ({ forceRefresh = false } = {}) => {
      if (!enabled || !datasourceId || !queryConfig) return;

      cancelPending();

      const controller = new AbortController();
      abortControllerRef.current = controller;
      const currentRequestId = ++requestIdRef.current;

      setPreviewLoading(true);
      setPreviewError('');
      if (hasDataRef.current) {
        setIsStale(true);
      }

      try {
        const { data } = await api.post(
          '/api/reports/preview',
          {
            datasource_id: Number(datasourceId),
            chart_type: chartType,
            query_config: queryConfig,
            force_refresh: forceRefresh,
          },
          { signal: controller.signal }
        );

        // Yalnızca en güncel isteğin cevabını uygula
        if (currentRequestId !== requestIdRef.current) return;

        hasDataRef.current = true;
        setPreviewData(data);
        setLastUpdatedAt(formatClock(new Date()));
        setIsStale(false);
      } catch (err) {
        if (
          axios.isCancel(err) ||
          err?.name === 'CanceledError' ||
          err?.code === 'ERR_CANCELED'
        ) {
          return;
        }
        if (currentRequestId !== requestIdRef.current) return;

        setPreviewError(err.response?.data?.detail || 'Önizleme oluşturulamadı.');
        if (hasDataRef.current) {
          setIsStale(true);
        }
      } finally {
        if (currentRequestId === requestIdRef.current) {
          abortControllerRef.current = null;
          setPreviewLoading(false);
        }
      }
    },
    // configSignature zaten queryConfig'in tüm alanlarını temsil eder
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [enabled, datasourceId, chartType, configSignature, cancelPending]
  );

  useEffect(() => {
    // Alan değiştiği anda bekleyen zamanlayıcıyı ve eski isteği hemen iptal et
    cancelPending();
    requestIdRef.current += 1;

    if (!enabled || !datasourceId || !configSignature) {
      setPreviewLoading(false);
      setPreviewError('');
      setPreviewData(null);
      hasDataRef.current = false;
      setIsStale(false);
      return undefined;
    }

    // 250 ms bekleme aralığında da kullanıcıya güncel olmadığını açıkça göster
    setPreviewLoading(true);
    setPreviewError('');
    if (hasDataRef.current) {
      setIsStale(true);
    }

    debounceTimerRef.current = setTimeout(() => {
      debounceTimerRef.current = null;
      executePreview({ forceRefresh: false });
    }, debounceMs);

    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
    };
  }, [
    enabled,
    datasourceId,
    chartType,
    configSignature,
    debounceMs,
    executePreview,
    cancelPending,
  ]);

  // Bileşen kapanırken açık isteği ve zamanlayıcıyı temizle
  useEffect(() => {
    return () => {
      cancelPending();
    };
  }, [cancelPending]);

  const refresh = useCallback(
    (forceRefresh = true) => {
      executePreview({ forceRefresh });
    },
    [executePreview]
  );

  return {
    previewData,
    previewLoading,
    previewError,
    lastUpdatedAt,
    isStale,
    refresh,
  };
}