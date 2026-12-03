-- Dış kaynaklardan (CSV, Excel, REST API) aktarılan tablolar için izole şema
CREATE SCHEMA IF NOT EXISTS imported_data;

-- Dinamik rapor sorgularının kullanacağı salt-okunur (READ-ONLY) kullanıcı
DO $$
BEGIN
    IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'bi_readonly') THEN
        CREATE ROLE bi_readonly LOGIN PASSWORD 'readonly_pass';
    END IF;
END
$$;

GRANT CONNECT ON DATABASE minibi_db TO bi_readonly;
GRANT USAGE ON SCHEMA imported_data TO bi_readonly;
GRANT SELECT ON ALL TABLES IN SCHEMA imported_data TO bi_readonly;
ALTER DEFAULT PRIVILEGES IN SCHEMA imported_data GRANT SELECT ON TABLES TO bi_readonly;

-- Hızlı test için örnek satış tablosu
CREATE TABLE IF NOT EXISTS imported_data.sample_sales (
    id SERIAL PRIMARY KEY,
    order_date DATE NOT NULL,
    city VARCHAR(100) NOT NULL,
    category VARCHAR(100) NOT NULL,
    product_name VARCHAR(150) NOT NULL,
    quantity INTEGER NOT NULL,
    total_amount NUMERIC(12, 2) NOT NULL
);

INSERT INTO imported_data.sample_sales (order_date, city, category, product_name, quantity, total_amount) VALUES
('2026-01-05', 'İstanbul', 'Elektronik', 'Laptop Pro 15', 3, 135000.00),
('2026-01-12', 'Ankara', 'Mobilya', 'Ergonomik Koltuk', 5, 42500.00),
('2026-01-18', 'İzmir', 'Elektronik', 'Kablosuz Kulaklık', 12, 36000.00),
('2026-02-02', 'İstanbul', 'Ofis', 'Monitör Standı', 8, 12000.00),
('2026-02-14', 'Bursa', 'Elektronik', '4K Monitör', 4, 48000.00),
('2026-02-21', 'Ankara', 'Elektronik', 'Laptop Pro 15', 2, 90000.00),
('2026-03-03', 'Samsun', 'Mobilya', 'Çalışma Masası', 6, 39000.00),
('2026-03-10', 'İstanbul', 'Elektronik', 'Mekanik Klavye', 15, 37500.00),
('2026-03-19', 'İzmir', 'Mobilya', 'Ergonomik Koltuk', 4, 34000.00),
('2026-04-04', 'Antalya', 'Ofis', 'Akıllı Tahta', 2, 56000.00),
('2026-04-15', 'İstanbul', 'Elektronik', '4K Monitör', 7, 84000.00),
('2026-04-27', 'Samsun', 'Elektronik', 'Kablosuz Kulaklık', 10, 30000.00);