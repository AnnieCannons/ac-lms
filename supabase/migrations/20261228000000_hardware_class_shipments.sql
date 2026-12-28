-- Class shipments: one walkthrough that assigns equipment to a whole group of students, then
-- records tracking numbers box by box. No addresses are stored.
-- See _plans/hardware-class-shipments.md. Safe to run more than once.

CREATE TABLE IF NOT EXISTS public.hardware_class_shipments (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name        text NOT NULL CHECK (length(btrim(name)) > 0),
  course_id   uuid REFERENCES public.courses(id) ON DELETE SET NULL,
  created_by  uuid REFERENCES public.users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- One row per student in the shipment. A device on a row whose box hasn't shipped is reserved
-- for that student; nothing is written to hardware_devices until it ships.
CREATE TABLE IF NOT EXISTS public.hardware_class_shipment_students (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  class_shipment_id    uuid NOT NULL REFERENCES public.hardware_class_shipments(id) ON DELETE CASCADE,
  student_id           uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  send_laptop          boolean NOT NULL DEFAULT true,
  laptop_device_id     uuid REFERENCES public.hardware_devices(id) ON DELETE SET NULL,
  charger_included     boolean NOT NULL DEFAULT true,
  -- The wifi device to send. NULL = staff haven't gone through this student yet.
  wifi_kind            text CHECK (wifi_kind IS NULL OR wifi_kind IN ('none', 'hotspot', 'booster')),
  wifi_source          text NOT NULL DEFAULT 'us' CHECK (wifi_source IN ('us', 'vendor')),
  wifi_vendor          text,
  wifi_device_id       uuid REFERENCES public.hardware_devices(id) ON DELETE SET NULL,
  wifi_separate_box    boolean NOT NULL DEFAULT false,
  notes                text,
  -- The box each item went out in (the same one when they travel together).
  laptop_shipment_id   uuid REFERENCES public.hardware_shipments(id) ON DELETE SET NULL,
  wifi_shipment_id     uuid REFERENCES public.hardware_shipments(id) ON DELETE SET NULL,
  updated_by           uuid REFERENCES public.users(id) ON DELETE SET NULL,
  updated_at           timestamptz NOT NULL DEFAULT now(),
  created_at           timestamptz NOT NULL DEFAULT now(),
  UNIQUE (class_shipment_id, student_id)
);

CREATE INDEX IF NOT EXISTS idx_hardware_class_shipment_students_student
  ON public.hardware_class_shipment_students(student_id);

-- A device can only be reserved for one student at a time.
CREATE UNIQUE INDEX IF NOT EXISTS uq_hardware_class_shipment_laptop
  ON public.hardware_class_shipment_students(laptop_device_id)
  WHERE laptop_device_id IS NOT NULL AND laptop_shipment_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_hardware_class_shipment_wifi
  ON public.hardware_class_shipment_students(wifi_device_id)
  WHERE wifi_device_id IS NOT NULL AND wifi_shipment_id IS NULL;

-- Staff read; every write goes through role-checked server actions.
ALTER TABLE public.hardware_class_shipments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hardware_class_shipment_students ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "staff read hardware_class_shipments" ON public.hardware_class_shipments;
CREATE POLICY "staff read hardware_class_shipments"
  ON public.hardware_class_shipments FOR SELECT
  USING (EXISTS (SELECT 1 FROM public.users WHERE users.id = auth.uid() AND users.role IN ('admin', 'instructor', 'staff')));

DROP POLICY IF EXISTS "staff read hardware_class_shipment_students" ON public.hardware_class_shipment_students;
CREATE POLICY "staff read hardware_class_shipment_students"
  ON public.hardware_class_shipment_students FOR SELECT
  USING (EXISTS (SELECT 1 FROM public.users WHERE users.id = auth.uid() AND users.role IN ('admin', 'instructor', 'staff')));

GRANT ALL ON TABLE public.hardware_class_shipments TO anon;
GRANT ALL ON TABLE public.hardware_class_shipments TO authenticated;
GRANT ALL ON TABLE public.hardware_class_shipments TO service_role;
GRANT ALL ON TABLE public.hardware_class_shipment_students TO anon;
GRANT ALL ON TABLE public.hardware_class_shipment_students TO authenticated;
GRANT ALL ON TABLE public.hardware_class_shipment_students TO service_role;
