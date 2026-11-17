-- Coût RÉEL de l'analyse visuelle, mesuré par Gemini à chaque appel (fonction « vision »).
-- À coller dans Supabase > SQL Editor, puis « Run ». Lecture seule : ne modifie rien.
-- Chaque ligne de consommation « vision » réussie porte le détail (colonne details) : modèle, images,
-- jetons image / texte / réponse, coût réel et estimé, budget, durée de l'appel. Aucune image, aucun texte.

-- 1. Moyennes par offre et par modèle (30 derniers jours).
select
  details->>'tier' as offre,
  details->>'model' as modele,
  count(*) as analyses,
  round(avg((details->>'costUsd')::numeric), 5) as cout_moyen_usd,
  round(max((details->>'costUsd')::numeric), 5) as cout_max_usd,
  round(avg((details->>'estimateUsd')::numeric), 5) as estime_moyen_usd,
  round(avg((details->>'images')::numeric), 1) as images_moy,
  round(avg((details->>'imageTokens')::numeric) / nullif(avg((details->>'images')::numeric), 0)) as jetons_par_image,
  round(avg((details->>'textTokens')::numeric)) as jetons_texte_moy,
  round(avg((details->>'outputTokens')::numeric + (details->>'thoughtsTokens')::numeric)) as jetons_reponse_moy,
  round(avg((details->>'ms')::numeric) / 1000, 1) as secondes_moy,
  sum(case when (details->>'trimmed')::int > 0 then 1 else 0 end) as reduites_par_le_budget
from public.usage_events
where kind = 'vision' and details is not null and created_at >= now() - interval '30 days'
group by 1, 2
order by 1, 2;

-- 2. Coût total du mois en cours et pire compte (pour vérifier la marge de chaque offre).
select
  sum((details->>'costUsd')::numeric) as cout_total_usd,
  count(*) as analyses,
  count(distinct user_id) as comptes
from public.usage_events
where kind = 'vision' and details is not null and created_at >= public.debut_du_mois();

select user_id, count(*) as analyses, round(sum((details->>'costUsd')::numeric), 4) as cout_usd
from public.usage_events
where kind = 'vision' and details is not null and created_at >= public.debut_du_mois()
group by user_id
order by cout_usd desc
limit 5;
