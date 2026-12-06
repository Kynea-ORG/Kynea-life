-- 70. TRADUCCIONES I18N DE ESTILOS DE BAILE EN BASE DE DATOS (dance_styles.translations)
--
-- Mueve las traducciones en/pt de `dance_styles` desde los JSON estáticos
-- (`messages/{en,pt}/catalog.json`) a la columna `translations` jsonb en
-- `public.dance_styles`, usando `name` como valor canónico en español (`es`).

ALTER TABLE public.dance_styles
  ADD COLUMN IF NOT EXISTS translations jsonb NOT NULL DEFAULT '{}'::jsonb;

UPDATE public.dance_styles AS ds
SET translations = ds.translations || v.translations
FROM (
  VALUES
    ('acroverticales',     '{"en": "Aerial Acrobatics", "pt": "Acrobacias Aéreas"}'::jsonb),
    ('bachata',            '{"en": "Bachata", "pt": "Bachata"}'::jsonb),
    ('ballet',             '{"en": "Ballet", "pt": "Balé"}'::jsonb),
    ('cha-cha-cha',        '{"en": "Cha-cha-cha", "pt": "Cha-cha-chá"}'::jsonb),
    ('contemporaneo',      '{"en": "Contemporary", "pt": "Contemporâneo"}'::jsonb),
    ('danzas-arabes',      '{"en": "Belly Dance", "pt": "Dança do Ventre"}'::jsonb),
    ('danzas-folkloricas', '{"en": "Folk Dance", "pt": "Danças Folclóricas"}'::jsonb),
    ('experimental',       '{"en": "Experimental", "pt": "Experimental"}'::jsonb),
    ('flexibilidad',       '{"en": "Flexibility", "pt": "Flexibilidade"}'::jsonb),
    ('heels',              '{"en": "Heels", "pt": "Heels"}'::jsonb),
    ('hip-hop',            '{"en": "Hip Hop", "pt": "Hip Hop"}'::jsonb),
    ('jazz-funk',          '{"en": "Jazz Funk", "pt": "Jazz Funk"}'::jsonb),
    ('jazz-lirico',        '{"en": "Lyrical Jazz", "pt": "Jazz Lírico"}'::jsonb),
    ('preparacion-fisica', '{"en": "Physical Conditioning", "pt": "Preparação Física"}'::jsonb),
    ('reggaeton',          '{"en": "Reggaeton", "pt": "Reggaeton"}'::jsonb),
    ('rock-and-roll',      '{"en": "Rock and Roll", "pt": "Rock and Roll"}'::jsonb),
    ('salsa',              '{"en": "Salsa", "pt": "Salsa"}'::jsonb),
    ('urbano',             '{"en": "Urban", "pt": "Urbano"}'::jsonb),
    ('vals',               '{"en": "Waltz", "pt": "Valsa"}'::jsonb)
) AS v(slug, translations)
WHERE ds.slug = v.slug;
