-- Retour arrière de 20261205020000_defis_officiels_2027.sql : retire les 12 défis du mois de 2027. EFFACE en cascade
-- les participations à ces défis (cumuls, choix du classement) et donc les badges de 2027. Rien d'autre. Rejouable.
delete from public.defis_officiels where month between date '2027-01-01' and date '2027-12-01';
