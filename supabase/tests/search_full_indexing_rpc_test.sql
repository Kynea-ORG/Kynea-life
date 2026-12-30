BEGIN;
SELECT plan(64);
SELECT ok(NOT has_table_privilege('anon','public.class_search_index','SELECT')
  AND NOT has_table_privilege('authenticated','public.class_search_index','SELECT')
  AND (SELECT relrowsecurity FROM pg_class WHERE oid='public.class_search_index'::regclass),
  'Índice privado con RLS');
SELECT ok(NOT has_function_privilege('authenticated','public.store_class_embedding(uuid,uuid,text,vector)','EXECUTE')
  AND has_function_privilege('service_role','public.store_class_embedding(uuid,uuid,text,vector)','EXECUTE'),
  'Sólo servicio escribe embeddings');
SELECT is((SELECT count(*) FROM pg_proc WHERE pronamespace='public'::regnamespace
  AND proname='match_classes_hybrid'), 1::bigint, 'Firma híbrida única');

INSERT INTO auth.users (id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,
  raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
VALUES ('aa112000-0000-4000-8000-000000000001','00000000-0000-0000-0000-000000000000',
  'authenticated','authenticated','idx112@example.test','',now(),
  '{"provider":"email","providers":["email"]}','{"name":"José Qz112","role":"profesor"}',now(),now());
UPDATE public.profiles SET whatsapp = '+51987654321' WHERE id = 'aa112000-0000-4000-8000-000000000001';
INSERT INTO public.venues (id,owner_id,name,district,city) VALUES
  ('cc112000-0000-4000-8000-000000000001','aa112000-0000-4000-8000-000000000001','Salón Ámbar','Jesús María','Lima');
INSERT INTO public.class_levels(id,name) VALUES (-1120,'Básico112');
INSERT INTO public.dance_styles(id,name,slug,translations) VALUES
  (-1120,'Contemporáneo112','contempo112','{"es":"Moderno112","en":"Contemporary112","pt":"Moderna112"}');
INSERT INTO public.classes(id,teacher_id,title,type,modality,price_type,booking_mode,status,end_date)
SELECT ('bb112000-0000-4000-8000-00000000000'||i)::uuid,'aa112000-0000-4000-8000-000000000001',
  'Qz112 '||i,t,CASE WHEN i=1 THEN 'Presencial' ELSE 'Online' END,'Gratis','none',
  CASE WHEN i=7 THEN 'draft' ELSE 'published' END,
  CASE WHEN i=8 THEN (now() AT TIME ZONE 'America/Lima')::date-2 END
FROM (VALUES (1,'taller'),(2,'workshop'),(3,'clase-suelta'),(4,'masterclass'),
  (5,'evento'),(6,'programa'),(7,'taller'),(8,'taller')) f(i,t);
UPDATE public.classes SET venue_id='cc112000-0000-4000-8000-000000000001', level_id=-1120,
  to_bring=ARRAY['Rodilleras'], footwear=ARRAY['Tacones'], requirements=ARRAY['Experiencia'],
  clothing='Malla elástica',what_you_learn=ARRAY['Giros'],for_whom='Jóvenes',
  short_description='Ritmos',full_description='Improvisación'
WHERE id='bb112000-0000-4000-8000-000000000001';
INSERT INTO public.class_styles(class_id,style_id,is_main)
VALUES ('bb112000-0000-4000-8000-000000000001',-1120,true);
INSERT INTO public.classes(id,teacher_id,external_organizer_name,external_info_url,created_by_superuser,
  title,type,modality,price_type,booking_mode,status)
VALUES ('dd112000-0000-4000-8000-000000000001',NULL,'Colectivo112','https://private112.example.test',true,
  'Feria112','evento','Presencial','Gratis','none','published');

UPDATE public.classes SET requirements=ARRAY['Sin experiencia previa']
  WHERE id='bb112000-0000-4000-8000-000000000002';
SET LOCAL ROLE anon;
SELECT ok(EXISTS(SELECT FROM public.search_published_class_ids(q)
  WHERE id='bb112000-0000-4000-8000-000000000001'), 'Encuentra '||q)
FROM unnest(ARRAY['jose qz112','contemporaneo112','moderno112','contemporary112','moderna112',
  'basico112','presencial','in person','taller','rodilleras','tacones','elastica','experiencia',
  'salon ambar','jesus maria','lima','giros','jovenes','ritmos','improvisacion','rodill josé']) q;
SELECT ok(EXISTS (SELECT FROM public.search_published_class_ids('colectivo112')
  WHERE id='dd112000-0000-4000-8000-000000000001'), 'Organizador externo');
SELECT is_empty($$SELECT FROM public.search_published_class_ids('private112')$$,'Sin URL de contacto');
SELECT is((SELECT count(*) FROM public.search_published_class_ids('qz112')),6::bigint,'Excluye borradores y vencidas');
SELECT is((SELECT count(*) FROM public.search_published_class_ids('qz112 online')),5::bigint,'Online');
SELECT is((SELECT count(*) FROM public.search_published_class_ids('qz112','{"noRequirements":true}')),
  5::bigint,'Sin requisitos');
SELECT is((SELECT count(*) FROM public.match_classes_hybrid(p_query=>'qz112',filter_no_requirements=>true)),
  5::bigint,'Sin requisitos incluye la opción sin experiencia previa');
SELECT is((SELECT count(*) FROM public.match_classes_hybrid(p_query=>'qz112',filter_no_requirements=>NULL)),
  6::bigint,'filter_no_requirements NULL no filtra requisitos');
SELECT is((SELECT count(*) FROM public.search_published_class_ids('qz112','{"types":[],"styles":null,"city":""}')),
  6::bigint,'Filtros vacíos o nulos se ignoran');
SELECT ok(EXISTS(SELECT FROM public.search_published_class_ids(NULL,'{"district":"jesus maria"}')
  WHERE id='bb112000-0000-4000-8000-000000000001'), 'Distrito sin tildes');
SELECT is((SELECT count(*) FROM public.search_published_class_ids('qz112','{}',5,2)),1::bigint,'Última página');
SELECT is((SELECT count(*) FROM public.match_classes_hybrid(p_query=>'qz112')),6::bigint,'Vigencia híbrida');
SELECT is((SELECT count(*) FROM public.match_classes_hybrid(p_query=>'qz112',filter_type=>t)),
  1::bigint,'Tipo exacto '||t)
FROM unnest(ARRAY['taller','workshop','clase-suelta','masterclass','evento','programa']) t;
SELECT ok(EXISTS(SELECT FROM public.search_published_class_ids('qz112 '||q)), 'Etiqueta '||q)
FROM unnest(ARRAY['drop-in','aula avulsa','program','event','workshop','masterclass']) q;
RESET ROLE;

INSERT INTO public.class_schedules(class_id,day_of_week,start_time,end_time)
VALUES ('bb112000-0000-4000-8000-000000000001',5,'22:00','03:00');
SELECT ok(search_internal.class_is_current('bb112000-0000-4000-8000-000000000001','2026-11-21','2026-11-22 02:59')
  AND NOT search_internal.class_is_current('bb112000-0000-4000-8000-000000000001','2026-11-21','2026-11-22 03:00'),
  'Vigencia nocturna Lima en el minuto de cierre');
CREATE TEMP TABLE snapshot112 AS SELECT class_id,content_version FROM public.class_search_index
  WHERE class_id='bb112000-0000-4000-8000-000000000001';
UPDATE public.classes SET views_count=views_count+1,contacts_count=contacts_count+1,title=title
  WHERE id='bb112000-0000-4000-8000-000000000001';
SELECT ok(EXISTS(SELECT FROM snapshot112 JOIN public.class_search_index USING(class_id,content_version)),
  'Contadores y cambios nulos mantienen versión');
UPDATE public.classes SET updated_at='2026-01-01T00:00:00Z'::timestamptz
  WHERE id='bb112000-0000-4000-8000-000000000001';
SELECT ok(public.store_class_embedding(class_id,content_version,'test',array_fill(1::real,ARRAY[768])::vector),
  'Escritura verificada') FROM snapshot112;
SELECT is((SELECT updated_at FROM public.classes WHERE id='bb112000-0000-4000-8000-000000000001'),
  '2026-01-01T00:00:00Z'::timestamptz, 'store_class_embedding preserva updated_at');
SELECT ok((SELECT bool_and(CASE WHEN id='bb112000-0000-4000-8000-000000000001'
    THEN similarity > 0.99 ELSE similarity IS NULL END)
  FROM public.match_classes_hybrid(array_fill(1::real,ARRAY[768])::vector,p_query=>'qz112')),
  'Ni similitud perfecta ni distancia cero para NULL');
SELECT is_empty($$SELECT FROM public.match_classes_hybrid(array_fill(0::real,ARRAY[768])::vector)
  WHERE id='bb112000-0000-4000-8000-000000000001'$$, 'Vector cero (NaN) se excluye y no pasa el umbral');
SELECT ok(EXISTS(SELECT FROM public.match_classes_hybrid(array_fill(0::real,ARRAY[768])::vector,p_query=>'qz112')
  WHERE id='bb112000-0000-4000-8000-000000000001' AND similarity IS NULL),
  'Vector cero devuelve similarity NULL sin romper coincidencia léxica');
SELECT ok(EXISTS(SELECT FROM public.match_classes_hybrid(array_fill(0.1::real,ARRAY[768])::vector,match_threshold=>0.99)
  WHERE id='bb112000-0000-4000-8000-000000000001' AND similarity >= 0.99),
  'Coincidencia vectorial idéntica tolera redondeo IEEE-754');
SELECT is((SELECT id FROM public.match_classes_hybrid(array_fill(1::real,ARRAY[768])::vector,
  p_query=>'qz112') LIMIT 1),'bb112000-0000-4000-8000-000000000001'::uuid,'RRF favorece coincidencia doble');
UPDATE public.profiles SET name='Ángela112' WHERE id='aa112000-0000-4000-8000-000000000001';
UPDATE public.venues SET name='Ático112' WHERE id='cc112000-0000-4000-8000-000000000001';
UPDATE public.class_levels SET name='Élite112' WHERE id=-1120;
UPDATE public.dance_styles SET name='Rueda112',translations='{"en":"Wheel112"}' WHERE id=-1120;
SELECT ok(EXISTS(SELECT FROM public.search_published_class_ids('angela112 atico112 elite112 rueda112 wheel112')),
  'Cambios de profesora, local, nivel, nombre y traducción del estilo');
SELECT is_empty($$SELECT FROM public.search_published_class_ids('contemporary112')$$,'Elimina traducción anterior');
SELECT ok(NOT public.store_class_embedding(class_id,content_version,'old',array_fill(2::real,ARRAY[768])::vector),
  'Rechaza escritura fuera de orden') FROM snapshot112;
SELECT is_empty($$SELECT FROM public.match_classes_hybrid(array_fill(1::real,ARRAY[768])::vector)
  WHERE id='bb112000-0000-4000-8000-000000000001'$$, 'Ignora vector obsoleto');
UPDATE public.dance_styles SET deleted_at=now() WHERE id=-1120;
SELECT is_empty($$SELECT FROM public.search_published_class_ids('wheel112')$$,'No indexa etiquetas históricas');
SELECT ok(EXISTS(SELECT FROM public.search_published_class_ids('qz112 rodilleras')),
  'La clase con estilo histórico sigue vigente');
UPDATE public.classes SET to_bring=ARRAY['Abanico112'] WHERE id='bb112000-0000-4000-8000-000000000001';
SELECT ok(EXISTS(SELECT FROM public.search_published_class_ids('abanico112'))
  AND NOT EXISTS(SELECT FROM public.search_published_class_ids('qz112 rodilleras')), 'Cambio efectivo de preparación');
UPDATE public.dance_styles SET deleted_at=NULL WHERE id=-1120;
DELETE FROM public.class_styles WHERE style_id=-1120;
SELECT is_empty($$SELECT FROM public.search_published_class_ids('wheel112')$$,'Mantiene el índice al quitar el estilo');
SELECT * FROM finish();
ROLLBACK;
