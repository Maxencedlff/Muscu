-- Défis du mois de 2027 (docs/DEFIS_MOIS.md) : recopie exacte de supabase/contenu/defis_officiels_2027.json, le fichier
-- versionné qui fait foi (tests/unit/defi-mois.mjs compare les deux, ligne par ligne). Un défi corrigé plus tard passe
-- par une nouvelle migration (la même requête, rejouable) : jamais à la main dans l'éditeur SQL.
-- Chaque défi s'affiche le 1er de son mois et se ferme le dernier jour (politique defis_officiels_ouverts et
-- private.defi_mois_open, 20261205010000_defis_officiels.sql).
insert into public.defis_officiels (month, title, exercise, measure, goal, per_day, blurb) values
  ('2027-01-01', '3 100 squats en janvier', 'Squat poids du corps', 'reps', 3100, 100,
   '100 squats par jour, en une ou plusieurs fois. C''est le total du mois qui compte.'),
  ('2027-02-01', '2 minutes de gainage par jour en février', 'Gainage (planche)', 'time', 3360, 120,
   'Planche sur les avant-bras, en une ou plusieurs fois : 56 minutes sur le mois.'),
  ('2027-03-01', '1 550 pompes en mars', 'Pompes', 'reps', 1550, 50,
   '50 par jour. Sur les genoux, elles comptent aussi.'),
  ('2027-04-01', '100 fentes par jour pendant 30 jours', 'Fentes', 'reps', 3000, 100,
   '50 par jambe, en alternant : 3 000 sur le mois.'),
  ('2027-05-01', '1 000 burpees en mai', 'Burpees', 'reps', 1000, 33,
   'Environ 33 par jour. Sans le saut si besoin.'),
  ('2027-06-01', '3 000 ponts fessiers en juin', 'Pont fessier', 'reps', 3000, 100,
   'Allongé sur le dos, pieds au sol : 100 par jour.'),
  ('2027-07-01', '30 minutes de marche rapide par jour en juillet', 'Marche rapide', 'time', 55800, 1800,
   'Dehors ou sur un tapis, d''un bon pas : 15 h 30 sur le mois.'),
  ('2027-08-01', '6 200 jumping jacks en août', 'Jumping jacks', 'reps', 6200, 200,
   '200 par jour, en quelques séries.'),
  ('2027-09-01', '90 secondes de chaise par jour en septembre', 'Chaise contre le mur', 'time', 2700, 90,
   'Dos au mur, cuisses à l''horizontale : 45 minutes sur le mois.'),
  ('2027-10-01', '3 100 crunchs en octobre', 'Crunch', 'reps', 3100, 100,
   '100 par jour, le bas du dos au sol.'),
  ('2027-11-01', '1 minute de gainage latéral par jour en novembre', 'Gainage latéral', 'time', 1800, 60,
   '30 secondes de chaque côté : 30 minutes sur le mois.'),
  ('2027-12-01', '3 000 pompes en décembre', 'Pompes', 'reps', 3000, 97,
   'Moins de 100 par jour pour finir l''année.')
on conflict (month) do update set title = excluded.title, exercise = excluded.exercise, measure = excluded.measure,
  goal = excluded.goal, per_day = excluded.per_day, blurb = excluded.blurb;
