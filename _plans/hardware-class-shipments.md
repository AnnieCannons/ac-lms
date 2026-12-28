# Class shipments

A walkthrough for sending a whole class their laptops and wifi devices. Built 2026-12-28 on `claude/feat/class-shipments`. Migration: `20261228000000_hardware_class_shipments.sql` (apply before using).

## Decisions (from Catie, 2026-12-28)
- Two parts: assign equipment first (which sets it aside), enter tracking numbers later. Students are told only when their box has a tracking number.
- A hotspot or booster can come from the vendor. It waits on "Waiting on vendor" (also on Needs attention) until its tracking number, and a hotspot's IMEI or phone number, are in; the device is added to the tracker then.
- Start from an Enrollment Readiness course. Everyone who finished and is waiting for equipment is included automatically, with no checkboxes (they looked like passing a student). Students in a current Enrollment Readiness course who haven't finished can't be added, on the page or on the server (`loadUnfinishedStudents`).
- Anyone who finishes after the shipment started joins it automatically (`joinClassShipment`, part of the once-only finish steps, so someone taken out by hand isn't put back), and the #student-hardware post says so. Unticking Completed takes them out unless something shipped.
- Laptops are picked by typing or scanning a tag or serial number, in stock only.
- A wifi device goes in the laptop's box unless "separate box" is ticked.
- Instructors, staff and admins only. No addresses; they stay in Airtable.

## How it works
- Rules: `src/lib/hardware-class-shipments.ts`. Loaders: `hardware-class-shipments-server.ts`. Actions: `hardware-class-shipment-actions.ts`.
- Reserved = picked on a row whose box hasn't shipped. The device stays `in_stock`; loan, ship and replacement actions refuse it for anyone else.
- The wifi choice is read-only here. It comes from `hardware_student_needs` (or a waitlisted hotspot/booster) and is changed on the student's equipment page or the onboarding page. If it changes after staff went through the student, the row is flagged.
- Shipping uses `shipToStudent`. Retrying a box links the one already recorded instead of sending twice.
- **Amazon** is a carrier with an optional arrival date (`arriving_by`) instead of a tracking number (saved as `''`): `usesArrivalDate`, `cleanTracking`. Show any shipment with `shipmentLabel`. Order numbers go in the staff-only note. It isn't listed as "Shipped, not confirmed" until that date passes. Migrations `20261228010000_hardware_amazon_carrier.sql` and `20261228020000_hardware_shipment_arriving_by.sql`.
- **Tracking numbers** (`/instructor/hardware/tracking-numbers?shipment=`, in the Hardware sidebar, newest shipment first): Name, Email address, Laptop, Hotspot and Booster tracking for every student, to copy (tab-separated) or download (CSV). The carrier is in each cell so spreadsheets don't round long all-digit numbers.
