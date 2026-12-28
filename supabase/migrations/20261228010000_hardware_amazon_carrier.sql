-- Amazon as a shipment carrier. Amazon often gives no tracking number, so it may be blank ('')
-- for Amazon only. Safe to run more than once.

ALTER TABLE public.hardware_shipments DROP CONSTRAINT IF EXISTS hardware_shipments_carrier_check;
ALTER TABLE public.hardware_shipments ADD CONSTRAINT hardware_shipments_carrier_check
  CHECK (carrier IN ('usps', 'ups', 'fedex', 'amazon', 'other'));

ALTER TABLE public.hardware_shipments DROP CONSTRAINT IF EXISTS hardware_shipments_tracking_number_check;
ALTER TABLE public.hardware_shipments ADD CONSTRAINT hardware_shipments_tracking_number_check
  CHECK (carrier = 'amazon' OR length(btrim(tracking_number)) > 0);
