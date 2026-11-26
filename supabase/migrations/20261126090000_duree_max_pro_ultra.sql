-- 26 novembre 2026 : durée maximale d'une vidéo ramenée à 1 h 30 (Pro) et 3 h (Ultra).
-- À coller dans Supabase > SQL Editor, puis « Run ». Le script peut être relancé sans danger.
-- Prérequis : 20261115120000_offres_gratuit_pro_ultra.sql. Aucune fonction à redéployer :
-- elles lisent la durée dans la base.

update public.plans set max_video_minutes = 90  where id = 'pro';
update public.plans set max_video_minutes = 180 where id = 'ultra';

select id, max_video_minutes from public.plans order by sort_order;
