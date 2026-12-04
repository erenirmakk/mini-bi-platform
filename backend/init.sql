-- Dış kaynaklardan (CSV, Excel, REST API) ve kurumsal modüllerden aktarılan tablolar için izole şema
CREATE SCHEMA IF NOT EXISTS imported_data;

-- Dinamik rapor sorgularının kullanacağı salt-okunur (READ-ONLY) kullanıcı
DO $$ BEGIN IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'bi_readonly') THEN CREATE ROLE bi_readonly LOGIN PASSWORD 'readonly_pass'; END IF; END $$;

GRANT CONNECT ON DATABASE minibi_db TO bi_readonly;
GRANT USAGE ON SCHEMA imported_data TO bi_readonly;
ALTER DEFAULT PRIVILEGES IN SCHEMA imported_data GRANT SELECT ON TABLES TO bi_readonly;

-- ============================================================================
-- 1. MALİ HİZMETLER: BÜTÇE VE HARCAMA GERÇEKLEŞMELERİ (2026)
-- ============================================================================
CREATE TABLE IF NOT EXISTS imported_data.butce_harcamalari (
    id SERIAL PRIMARY KEY,
    islem_tarihi DATE NOT NULL,
    donem VARCHAR(7) NOT NULL,
    daire_baskanligi VARCHAR(120) NOT NULL,
    ilce VARCHAR(60) NOT NULL,
    harcama_kalemi VARCHAR(100) NOT NULL,
    planlanan_butce NUMERIC(14, 2) NOT NULL,
    gerceklesen_harcama NUMERIC(14, 2) NOT NULL
);

INSERT INTO imported_data.butce_harcamalari
(islem_tarihi, donem, daire_baskanligi, ilce, harcama_kalemi, planlanan_butce, gerceklesen_harcama) VALUES
('2026-01-15', '2026-01', 'Fen İşleri Dairesi', 'İlkadım', 'Yol ve Asfalt Yatırımı', 42000000.00, 38500000.00),
('2026-01-22', '2026-01', 'Ulaşım Dairesi', 'Atakum', 'Toplu Taşıma İşletme', 28000000.00, 26400000.00),
('2026-01-28', '2026-01', 'Sosyal Hizmetler Dairesi', 'Canik', 'Sosyal Destek ve Yardım', 14500000.00, 13900000.00),
('2026-02-10', '2026-02', 'Çevre Koruma Dairesi', 'Tekkeköy', 'Atık Yönetimi ve Geri Dönüşüm', 19000000.00, 17800000.00),
('2026-02-18', '2026-02', 'Fen İşleri Dairesi', 'Bafra', 'Kırsal Yol Yapımı', 31000000.00, 29200000.00),
('2026-02-25', '2026-02', 'Park ve Bahçeler Dairesi', 'Atakum', 'Sahil ve Yeşil Alan Bakımı', 12000000.00, 11100000.00),
('2026-03-08', '2026-03', 'Fen İşleri Dairesi', 'Çarşamba', 'Köprü ve Kavşak Düzenleme', 36000000.00, 33400000.00),
('2026-03-19', '2026-03', 'Bilgi İşlem Dairesi', 'İlkadım', 'Akıllı Şehir ve Altyapı', 16500000.00, 15200000.00),
('2026-03-27', '2026-03', 'İtfaiye Dairesi', 'Terme', 'Araç ve Ekipman Yenileme', 18000000.00, 17400000.00),
('2026-04-11', '2026-04', 'Ulaşım Dairesi', 'İlkadım', 'Akıllı Kavşak ve Sinyalizasyon', 24000000.00, 22900000.00),
('2026-04-20', '2026-04', 'Sosyal Hizmetler Dairesi', 'Vezirköprü', 'Eğitim ve Gıda Desteği', 13000000.00, 12650000.00),
('2026-04-28', '2026-04', 'Kültür ve Sosyal İşler Dairesi', 'İlkadım', 'Kültür Sanat ve Etkinlik', 9500000.00, 8900000.00),
('2026-05-09', '2026-05', 'Fen İşleri Dairesi', 'Atakum', 'Bulvar ve Kaldırım Yenileme', 45000000.00, 43100000.00),
('2026-05-19', '2026-05', 'Çevre Koruma Dairesi', 'Havza', 'Katı Atık Transfer İstasyonu', 17500000.00, 16200000.00),
('2026-05-26', '2026-05', 'Park ve Bahçeler Dairesi', 'Canik', 'Mesire ve Çocuk Oyun Alanı', 11000000.00, 10400000.00),
('2026-06-12', '2026-06', 'Ulaşım Dairesi', 'Tekkeköy', 'Raylı Sistem Bakım Onarım', 32000000.00, 30800000.00),
('2026-06-21', '2026-06', 'Fen İşleri Dairesi', '19 Mayıs', 'Sahil Yolu ve Drenaj', 22000000.00, 20700000.00),
('2026-07-08', '2026-07', 'Fen İşleri Dairesi', 'Kavak', 'Grup Yolu Sıcak Asfalt', 27000000.00, 25900000.00),
('2026-07-19', '2026-07', 'Sosyal Hizmetler Dairesi', 'Bafra', 'Evde Bakım ve Sağlık Hizmeti', 15000000.00, 14400000.00),
('2026-08-14', '2026-08', 'Çevre Koruma Dairesi', 'Alaçam', 'İklim Değişikliği ve Temizlik', 14000000.00, 13100000.00),
('2026-08-24', '2026-08', 'Fen İşleri Dairesi', 'Ladik', 'Kırsal Mahalle Altyapı', 19500000.00, 18300000.00),
('2026-09-10', '2026-09', 'Ulaşım Dairesi', 'İlkadım', 'Elektrikli Otobüs Şarj Altyapısı', 38000000.00, 36200000.00),
('2026-09-22', '2026-09', 'Bilgi İşlem Dairesi', 'Atakum', 'Veri Merkezi ve Siber Güvenlik', 18500000.00, 17900000.00),
('2026-10-12', '2026-10', 'Fen İşleri Dairesi', 'Canik', 'Heyelan Önleme ve İstinat Duvarı', 34000000.00, 32800000.00),
('2026-10-25', '2026-10', 'Sosyal Hizmetler Dairesi', 'İlkadım', 'Öğrenci ve Aile Destek Paketi', 19000000.00, 18600000.00),
('2026-11-11', '2026-11', 'İtfaiye Dairesi', 'Bafra', 'Bölge İtfaiye İstasyonu Güçlendirme', 21000000.00, 19800000.00),
('2026-11-24', '2026-11', 'Fen İşleri Dairesi', 'Terme', 'Yağmur Suyu ve Yol Rehabilitasyonu', 29500000.00, 28100000.00),
('2026-12-01', '2026-12', 'Ulaşım Dairesi', 'Çarşamba', 'İlçe Terminal ve Durak Modernizasyonu', 23000000.00, 21500000.00);

-- ============================================================================
-- 2. ÇÖZÜM MERKEZİ (ALO 153): VATANDAŞ TALEP VE ŞİKAYET TAKİBİ
-- ============================================================================
CREATE TABLE IF NOT EXISTS imported_data.alo153_talepler (
    id SERIAL PRIMARY KEY,
    basvuru_tarihi DATE NOT NULL,
    donem VARCHAR(7) NOT NULL,
    ilce VARCHAR(60) NOT NULL,
    daire_baskanligi VARCHAR(120) NOT NULL,
    kategori VARCHAR(100) NOT NULL,
    durum VARCHAR(40) NOT NULL,
    talep_sayisi INTEGER NOT NULL,
    cozum_suresi_saat NUMERIC(6, 2) NOT NULL,
    memnuniyet_puani NUMERIC(4, 2) NOT NULL
);

INSERT INTO imported_data.alo153_talepler
(basvuru_tarihi, donem, ilce, daire_baskanligi, kategori, durum, talep_sayisi, cozum_suresi_saat, memnuniyet_puani) VALUES
('2026-01-18', '2026-01', 'İlkadım', 'Ulaşım Dairesi', 'Toplu Taşıma ve Sefer', 'Çözüldü', 420, 14.50, 4.30),
('2026-01-25', '2026-01', 'Atakum', 'Fen İşleri Dairesi', 'Yol ve Asfalt Bakım', 'Çözüldü', 310, 36.00, 4.10),
('2026-02-14', '2026-02', 'Canik', 'Çevre Koruma Dairesi', 'Temizlik ve Atık Toplama', 'Çözüldü', 265, 11.20, 4.55),
('2026-02-22', '2026-02', 'Bafra', 'Fen İşleri Dairesi', 'Kırsal Yol Onarımı', 'Çözüldü', 240, 44.50, 3.95),
('2026-03-11', '2026-03', 'Çarşamba', 'Sosyal Hizmetler Dairesi', 'Sosyal Yardım Başvurusu', 'Çözüldü', 285, 22.00, 4.65),
('2026-03-24', '2026-03', 'İlkadım', 'Zabıta Dairesi', 'Denetim ve Gürültü', 'Çözüldü', 355, 8.40, 4.40),
('2026-04-09', '2026-04', 'Atakum', 'Park ve Bahçeler Dairesi', 'Park ve Yeşil Alan', 'Çözüldü', 295, 19.50, 4.50),
('2026-04-21', '2026-04', 'Tekkeköy', 'Çevre Koruma Dairesi', 'Hava ve Çevre Denetimi', 'İşlemde', 180, 28.00, 3.85),
('2026-05-12', '2026-05', 'Terme', 'Fen İşleri Dairesi', 'Yol ve Asfalt Bakım', 'Çözüldü', 195, 38.20, 4.05),
('2026-05-27', '2026-05', 'İlkadım', 'Sosyal Hizmetler Dairesi', 'Evde Bakım Talebi', 'Çözüldü', 390, 16.80, 4.75),
('2026-06-15', '2026-06', 'Atakum', 'Ulaşım Dairesi', 'Tramvay ve Ring Saatleri', 'Çözüldü', 460, 12.60, 4.35),
('2026-06-28', '2026-06', 'Vezirköprü', 'Fen İşleri Dairesi', 'Kırsal Yol Onarımı', 'İşlemde', 175, 48.00, 3.90),
('2026-07-14', '2026-07', '19 Mayıs', 'Park ve Bahçeler Dairesi', 'Sahil Temizliği ve Bakım', 'Çözüldü', 210, 15.40, 4.60),
('2026-07-29', '2026-07', 'Havza', 'Sosyal Hizmetler Dairesi', 'Sosyal Yardım Başvurusu', 'Çözüldü', 145, 24.00, 4.50),
('2026-08-16', '2026-08', 'Bafra', 'Çevre Koruma Dairesi', 'Sokak Hayvanları ve Bakım', 'Çözüldü', 230, 18.00, 4.45),
('2026-08-29', '2026-08', 'Canik', 'Ulaşım Dairesi', 'Durak ve Güzergah Talebi', 'İnceleniyor', 165, 31.50, 4.00),
('2026-09-13', '2026-09', 'İlkadım', 'Fen İşleri Dairesi', 'Kaldırım ve Aydınlatma', 'Çözüldü', 380, 26.40, 4.25),
('2026-09-26', '2026-09', 'Kavak', 'Fen İşleri Dairesi', 'Kırsal Yol Onarımı', 'Çözüldü', 130, 41.00, 4.10),
('2026-10-10', '2026-10', 'Atakum', 'Zabıta Dairesi', 'Trafik ve İşgaliye', 'Çözüldü', 340, 9.20, 4.55),
('2026-10-24', '2026-10', 'Çarşamba', 'Ulaşım Dairesi', 'İlçe Otobüs Seferleri', 'İşlemde', 225, 21.50, 4.15),
('2026-11-12', '2026-11', 'İlkadım', 'Çevre Koruma Dairesi', 'Temizlik ve Atık Toplama', 'Çözüldü', 410, 10.50, 4.60),
('2026-11-26', '2026-11', 'Tekkeköy', 'Fen İşleri Dairesi', 'Yağmur Suyu Izgara Bakımı', 'İnceleniyor', 190, 29.00, 4.05),
('2026-12-02', '2026-12', 'Atakum', 'Ulaşım Dairesi', 'Toplu Taşıma ve Sefer', 'İşlemde', 275, 13.80, 4.30);

-- ============================================================================
-- 3. FEN İŞLERİ VE STRATEJİ: YATIRIM PROJELERİ TAKİBİ
-- ============================================================================
CREATE TABLE IF NOT EXISTS imported_data.yatirim_projeleri (
    id SERIAL PRIMARY KEY,
    baslangic_tarihi DATE NOT NULL,
    proje_adi VARCHAR(180) NOT NULL,
    daire_baskanligi VARCHAR(120) NOT NULL,
    ilce VARCHAR(60) NOT NULL,
    proje_durumu VARCHAR(50) NOT NULL,
    sozlesme_bedeli NUMERIC(14, 2) NOT NULL,
    harcanan_tutar NUMERIC(14, 2) NOT NULL,
    fiziki_gerceklesme_yuzde NUMERIC(5, 2) NOT NULL
);

INSERT INTO imported_data.yatirim_projeleri
(baslangic_tarihi, proje_adi, daire_baskanligi, ilce, proje_durumu, sozlesme_bedeli, harcanan_tutar, fiziki_gerceklesme_yuzde) VALUES
('2026-01-10', 'Atakum Batı Çevre Yolu Bağlantı Kavşağı', 'Fen İşleri Dairesi', 'Atakum', 'Devam Ediyor', 185000000.00, 129500000.00, 72.00),
('2026-01-20', 'İlkadım Akıllı Ulaşım ve Trafik Kontrol Merkezi', 'Ulaşım Dairesi', 'İlkadım', 'Tamamlandı', 94000000.00, 91200000.00, 100.00),
('2026-02-05', 'Canik Millet Bahçesi 2. Etap Rekreasyon', 'Park ve Bahçeler Dairesi', 'Canik', 'Devam Ediyor', 78000000.00, 52000000.00, 68.50),
('2026-02-18', 'Bafra Tarımsal Ürün Lojistik ve Hal Kompleksi', 'Fen İşleri Dairesi', 'Bafra', 'Devam Ediyor', 142000000.00, 88000000.00, 64.00),
('2026-03-04', 'Tekkeköy Katı Atık Ayrıştırma ve Enerji Tesisi', 'Çevre Koruma Dairesi', 'Tekkeköy', 'Devam Ediyor', 210000000.00, 151000000.00, 75.00),
('2026-03-22', 'Çarşamba İlçe Terminali ve Aktarma Merkezi', 'Ulaşım Dairesi', 'Çarşamba', 'Tamamlandı', 66000000.00, 64800000.00, 100.00),
('2026-04-15', 'Vezirköprü Kırsal Grup Yolları Sıcak Asfalt', 'Fen İşleri Dairesi', 'Vezirköprü', 'Devam Ediyor', 98000000.00, 71500000.00, 74.00),
('2026-05-10', 'İlkadım Engelsiz Yaşam ve Sosyal Destek Merkezi', 'Sosyal Hizmetler Dairesi', 'İlkadım', 'Tamamlandı', 54000000.00, 52900000.00, 100.00),
('2026-06-01', 'Terme Sahil Kıyı Tahkimat ve Yağmur Suyu Hattı', 'Fen İşleri Dairesi', 'Terme', 'Devam Ediyor', 84000000.00, 46200000.00, 56.00),
('2026-07-12', 'Havza Termal Turizm Bölgesi Çevre Düzenlemesi', 'Park ve Bahçeler Dairesi', 'Havza', 'İhale Aşamasında', 62000000.00, 8500000.00, 15.00),
('2026-08-20', '19 Mayıs Gençlik ve Bilim Merkezi', 'Kültür ve Sosyal İşler Dairesi', '19 Mayıs', 'Devam Ediyor', 73000000.00, 31000000.00, 44.00),
('2026-09-15', 'Kavak - Ladik Kırsal Bağlantı Yolu Rehabilitasyonu', 'Fen İşleri Dairesi', 'Kavak', 'İhale Aşamasında', 89000000.00, 12000000.00, 18.00);

-- ============================================================================
-- 4. ULAŞIM DAİRESİ (SAMULAŞ): TOPLU TAŞIMA İSTATİSTİKLERİ
-- ============================================================================
CREATE TABLE IF NOT EXISTS imported_data.ulasim_istatistikleri (
    id SERIAL PRIMARY KEY,
    tarih DATE NOT NULL,
    donem VARCHAR(7) NOT NULL,
    hat_turu VARCHAR(60) NOT NULL,
    hat_adi VARCHAR(120) NOT NULL,
    ilce VARCHAR(60) NOT NULL,
    yolcu_sayisi INTEGER NOT NULL,
    sefer_sayisi INTEGER NOT NULL,
    doluluk_orani NUMERIC(5, 2) NOT NULL
);

INSERT INTO imported_data.ulasim_istatistikleri
(tarih, donem, hat_turu, hat_adi, ilce, yolcu_sayisi, sefer_sayisi, doluluk_orani) VALUES
('2026-01-31', '2026-01', 'Tramvay', 'OMÜ - Tekkeköy Raylı Sistem', 'İlkadım', 1840000, 9200, 78.50),
('2026-01-31', '2026-01', 'Ekspres Hat', 'E1 Ekspres (Belediye Evleri - OMÜ)', 'Atakum', 415000, 3800, 74.20),
('2026-02-28', '2026-02', 'Tramvay', 'OMÜ - Tekkeköy Raylı Sistem', 'Atakum', 1760000, 8600, 76.80),
('2026-02-28', '2026-02', 'Ring Otobüs', 'R11 Atakum Ring', 'Atakum', 310000, 4100, 69.40),
('2026-03-31', '2026-03', 'Tramvay', 'OMÜ - Tekkeköy Raylı Sistem', 'İlkadım', 2020000, 9500, 82.10),
('2026-03-31', '2026-03', 'İlçe Otobüsü', 'Bafra - Samsun Merkez', 'Bafra', 195000, 1850, 71.00),
('2026-04-30', '2026-04', 'Tramvay', 'OMÜ - Tekkeköy Raylı Sistem', 'Tekkeköy', 1980000, 9300, 80.40),
('2026-04-30', '2026-04', 'Ekspres Hat', 'E4 Ekspres (Canik - Araştırma Hast.)', 'Canik', 385000, 3550, 75.60),
('2026-05-31', '2026-05', 'Tramvay', 'OMÜ - Tekkeköy Raylı Sistem', 'Atakum', 2150000, 9700, 84.30),
('2026-05-31', '2026-05', 'İlçe Otobüsü', 'Çarşamba - Samsun Merkez', 'Çarşamba', 218000, 1980, 73.50),
('2026-06-30', '2026-06', 'Tramvay', 'OMÜ - Tekkeköy Raylı Sistem', 'İlkadım', 1920000, 9400, 77.90),
('2026-06-30', '2026-06', 'Ring Otobüs', 'R22 Canik - İlkadım Ring', 'Canik', 295000, 3900, 68.20),
('2026-07-31', '2026-07', 'Tramvay', 'OMÜ - Tekkeköy Raylı Sistem', 'Atakum', 1890000, 9500, 76.10),
('2026-07-31', '2026-07', 'Ekspres Hat', 'E1 Ekspres (Belediye Evleri - OMÜ)', 'Atakum', 442000, 3950, 79.00),
('2026-08-31', '2026-08', 'Tramvay', 'OMÜ - Tekkeköy Raylı Sistem', 'İlkadım', 1960000, 9600, 79.40),
('2026-08-31', '2026-08', 'İlçe Otobüsü', '19 Mayıs - Samsun Sahil Hattı', '19 Mayıs', 174000, 1620, 72.80),
('2026-09-30', '2026-09', 'Tramvay', 'OMÜ - Tekkeköy Raylı Sistem', 'Atakum', 2280000, 9900, 86.50),
('2026-09-30', '2026-09', 'Ring Otobüs', 'R10 Kampüs - Körfez Ring', 'Atakum', 398000, 4400, 81.20),
('2026-10-31', '2026-10', 'Tramvay', 'OMÜ - Tekkeköy Raylı Sistem', 'İlkadım', 2390000, 10100, 88.10),
('2026-10-31', '2026-10', 'Ekspres Hat', 'E5 Ekspres (Tekkeköy - Meydan)', 'Tekkeköy', 468000, 4100, 82.40),
('2026-11-30', '2026-11', 'Tramvay', 'OMÜ - Tekkeköy Raylı Sistem', 'İlkadım', 2310000, 9850, 85.70),
('2026-11-30', '2026-11', 'İlçe Otobüsü', 'Terme - Samsun Merkez', 'Terme', 162000, 1520, 69.80);

-- Oluşturulan tüm tablolar için salt-okunur kullanıcıya okuma yetkisi ver
GRANT SELECT ON ALL TABLES IN SCHEMA imported_data TO bi_readonly;
