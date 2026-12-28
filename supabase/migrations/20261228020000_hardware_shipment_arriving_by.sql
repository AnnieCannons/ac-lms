-- When an Amazon order should arrive (Amazon gives a date rather than a tracking number).
-- Safe to run more than once.

ALTER TABLE public.hardware_shipments ADD COLUMN IF NOT EXISTS arriving_by date;
