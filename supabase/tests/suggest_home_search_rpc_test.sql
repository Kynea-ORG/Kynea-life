-- Ejecutar aisladamente: supabase test db supabase/tests/suggest_home_search_rpc_test.sql
BEGIN;
SELECT plan(31);

SELECT ok((SELECT NOT prosecdef AND provolatile = 's' AND 'plan_cache_mode=force_custom_plan' = ANY(proconfig)
  FROM pg_proc WHERE oid = 'public.suggest_home_search(text,int,int)'::regprocedure), 'Invoker, estable y plan por consulta');
SELECT ok(NOT has_schema_privilege('anon','search_internal','CREATE')
  AND NOT has_schema_privilege('authenticated','search_internal','CREATE'), 'Esquema interno sin escritura pública');
SELECT is(search_internal.normalize_search_text(E'  José\t  PÉREZ  '), 'jose perez', 'Tildes, controles y espacios');
SELECT ok((SELECT bool_and(suggest_home_search(q) = '{"classes":[],"profiles":[]}'::jsonb)
  FROM unnest(ARRAY[NULL,'',' x ',repeat('x',121),repeat(' ',513)||'zz']) q), 'Entradas inválidas');

-- M32 crea los perfiles y M28 sus slugs. M67 exige contacto para publicar.
INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
SELECT ('aa111000-0000-4000-8000-00000000000'||i)::uuid, '00000000-0000-0000-0000-000000000000',
  'authenticated','authenticated','predict111-'||i||'@example.test','',now(),
  '{"provider":"email","providers":["email"]}'::jsonb, jsonb_build_object('name',n,'role',r),now(),now()
FROM (VALUES (1,'Qz111 José  Pérez','profesor'),(2,'Qz111 Pendiente','academia'),
  (3,'Qz111 Aprobada','academia'),(4,'Qz111 Alumno','alumno'),(5,'Qz111 Sin URL','profesor')) f(i,n,r);
UPDATE public.profiles SET whatsapp = '+51987654321' WHERE id = 'aa111000-0000-4000-8000-000000000001';
UPDATE public.profiles SET academia_approved_at = now() WHERE id = 'aa111000-0000-4000-8000-000000000003';
UPDATE public.profiles SET slug = E'\t ' WHERE id = 'aa111000-0000-4000-8000-000000000005';

INSERT INTO public.dance_styles(id,name,slug,deleted_at) VALUES
  (-1113,'Qz111 A','qz111-a',null),(-1112,'Qz111 B','qz111-b',null),
  (-1111,'Qz111 Archivo','qz111-archivo',now());

INSERT INTO public.classes(id,teacher_id,title,type,modality,price_type,booking_mode,status,end_date,views_count)
SELECT ('bb111000-0000-4000-8000-00000000000'||i)::uuid,'aa111000-0000-4000-8000-000000000001',
  title,'taller','Presencial','Gratis','none',CASE WHEN i=5 THEN 'draft' ELSE 'published' END,
  CASE WHEN i=6 THEN (now() AT TIME ZONE 'America/Lima')::date - 1 END, i
FROM (VALUES (1,'Qz111'),(2,'Qz111 Ritmó  Latino'),(3,'Baile Qz111'),(4,'A-Qz111'),
  (5,'Qz111 Borrador'),(6,'Qz111 Ayer'),(7,'Qz111 Sin categoría'),(8,'Literal111 !%_'),
  (9,'Literal111 !AB')) f(i,title);
INSERT INTO public.class_styles(class_id,style_id,is_main)
SELECT id,-1112,false FROM public.classes WHERE id::text LIKE 'bb111000-%' AND title <> 'Qz111 Sin categoría';
INSERT INTO public.class_styles(class_id,style_id,is_main) VALUES
  ('bb111000-0000-4000-8000-000000000001',-1111,true),
  ('bb111000-0000-4000-8000-000000000002',-1113,false);

INSERT INTO public.classes(id,teacher_id,external_organizer_name,external_info_url,created_by_superuser,
  title,type,modality,price_type,booking_mode,status)
VALUES ('dd111000-0000-4000-8000-000000000001',NULL,'Colectivo de danza','https://example.test/evento',true,
  'Externo111','evento','Presencial','Gratis','none','published');
INSERT INTO public.class_styles(class_id,style_id,is_main)
VALUES ('dd111000-0000-4000-8000-000000000001',-1112,true);

-- Sábado 21/11/2026. El último turno empieza y termina en el mismo minuto.
INSERT INTO public.class_schedules(class_id,day_of_week,start_time,end_time) VALUES
  ('bb111000-0000-4000-8000-000000000001',5,'14:00','16:00'),
  ('bb111000-0000-4000-8000-000000000001',5,'22:00','03:00:58'),
  ('bb111000-0000-4000-8000-000000000001',4,'23:00','06:00'),
  ('bb111000-0000-4000-8000-000000000001',5,'04:00:50','04:00:10');
SELECT ok(search_internal.class_is_current('bb111000-0000-4000-8000-000000000001','2026-11-21','2026-11-22 02:59:59'), 'Turno nocturno sigue a las 02:59');
SELECT ok(NOT search_internal.class_is_current('bb111000-0000-4000-8000-000000000001','2026-11-21','2026-11-22 03:00'), 'A las 03:00 expira, ignora segundos y otro día');
SELECT ok(NOT search_internal.class_is_current('bb111000-0000-4000-8000-000000000001','2026-11-21','2026-11-23 01:00'), 'Nunca se prolonga dos noches');
SELECT ok(search_internal.class_is_current('bb111000-0000-4000-8000-000000000001','2026-11-21','2026-11-21 23:59'), 'Hoy sigue vigente');

-- Más filas que los dos topes públicos, empatadas en popularidad y fecha.
INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
SELECT md5('limite111-'||i)::uuid, '00000000-0000-0000-0000-000000000000',
  'authenticated','authenticated','limite111-'||i||'@example.test','',now(),
  '{"provider":"email","providers":["email"]}'::jsonb,
  jsonb_build_object('name','Limite111 '||i,'role','profesor'),now(),now()
FROM generate_series(1,9) i;

INSERT INTO public.classes(id,teacher_id,title,type,modality,price_type,booking_mode,status)
SELECT ('cc111000-0000-4000-8000-00000000000'||i)::uuid, 'aa111000-0000-4000-8000-000000000001',
  'Limite111 '||i, 'taller','Presencial','Gratis','none','published'
FROM generate_series(9,1,-1) i;
INSERT INTO public.class_styles(class_id,style_id,is_main)
SELECT id,-1112,true FROM public.classes WHERE id::text LIKE 'cc111000-%';

SET LOCAL ROLE anon;
SELECT ok(suggest_home_search('externo111')->'classes' @>
  '[{"id":"dd111000-0000-4000-8000-000000000001","teacher_id":null,"style_slug":"qz111-b"}]'::jsonb,
  'Clase pública de organizador externo conserva teacher_id nulo y categoría canónica');
SELECT is(jsonb_array_length(suggest_home_search('limite111',99)->'classes'),8,'Máximo ocho clases');
SELECT is(jsonb_array_length(suggest_home_search('limite111',NULL,99)->'profiles'),6,'Máximo seis perfiles');
SELECT is(jsonb_array_length(suggest_home_search('limite111',NULL,NULL)->'classes'),4,'Por defecto cuatro clases');
SELECT is(jsonb_array_length(suggest_home_search('limite111')->'profiles'),3,'Por defecto tres perfiles');
SELECT is(suggest_home_search('limite111')#>>'{classes,0,title}','Limite111 1','Desempate determinista por id');
SELECT is((suggest_home_search('qz111')#>'{classes,0}') - ARRAY['id','slug','title','type','teacher_id','style_slug','main_style'],
  '{}'::jsonb,'Solo datos públicos de la clase');
SELECT is(jsonb_path_query_array(suggest_home_search('qz111', 8), '$.classes[*].title'),
  '["Qz111","Qz111 Ritmó  Latino","Baile Qz111","A-Qz111"]'::jsonb, 'Ranking y exclusión de borradores, vencidas y sin estilo');
SELECT is(suggest_home_search('qz111')#>>'{classes,0,style_slug}', 'qz111-archivo','Mantiene slug archivado');
SELECT is(suggest_home_search('qz111')#>'{classes,0,main_style}', 'null'::jsonb,'Oculta etiqueta archivada');
SELECT is(suggest_home_search(E'RITMO\t LATINO')#>>'{classes,0,style_slug}', 'qz111-a','Dos secundarios en orden inverso');
SELECT ok(NOT (suggest_home_search('qz',8)->'classes' @> '[{"title":"A-Qz111"}]'), 'Dos letras no buscan tras guion');
SELECT ok(suggest_home_search('qz',8)->'classes' @> '[{"title":"Baile Qz111"}]', 'Dos letras sí buscan tras espacio');
SELECT is(jsonb_array_length(suggest_home_search('literal111 !%_')->'classes'),1,'Escape de !, % y _');
SELECT is(jsonb_array_length(suggest_home_search('qz111')->'profiles'),2,'Excluye pendiente, alumno y slug vacío');
SELECT is(suggest_home_search('qz111 jose perez')#>>'{profiles,0,role}','profesor','Perfil sin tildes ni espacios repetidos');
SELECT is(suggest_home_search('qz111 aprobada')#>>'{profiles,0,role}','academia','Academia aprobada');
SELECT is((suggest_home_search('qz111')#>'{profiles,0}') - ARRAY['id','slug','role','name','photo_url'], '{}'::jsonb,'Solo datos públicos');
SELECT is(jsonb_array_length(suggest_home_search('qz111',0)->'classes'),1,'Límite inferior de clases');
SELECT is(jsonb_array_length(suggest_home_search('qz111',NULL,-1)->'profiles'),1,'Límite inferior de perfiles');
RESET ROLE;

SET LOCAL request.jwt.claims = '{"role":"authenticated","sub":"aa111000-0000-4000-8000-000000000001"}';
SET LOCAL ROLE authenticated;
SELECT is(jsonb_array_length(suggest_home_search('qz111',8)->'classes'),4,'Ni el propietario recibe borradores');
SELECT is(jsonb_array_length(suggest_home_search('qz111')->'profiles'),2,'Misma vista pública para authenticated');
SELECT public.update_class_atomic('bb111000-0000-4000-8000-000000000009','{"title":"Nuevo111"}',p_sync_access => false);
SELECT is(suggest_home_search('nuevo111')#>>'{classes,0,id}','bb111000-0000-4000-8000-000000000009','M108 actualiza el título indexado como dueño');
RESET ROLE;
SELECT * FROM finish();
ROLLBACK;
