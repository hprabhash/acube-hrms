# Asset management, custody and maintenance

**Who:** employees (my assets, requests), IT admin (inventory, custody, maintenance, licences). **Screens:**
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/11-01_my-assets-requests.png`
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/11-02_it-assets-custody.png`
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/11-03_asset-inventory.png`
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/11-04_help-desk-it-queue.png`
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/11-05_asset-requests-it-admin.png`
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/05-04_it-approvals.png`

## My assets (employee)

- Header card (§27) with 4 stats: assigned items (declared value), open requests, next warranty end, laptop refresh date. Actions: Request accessory, **Report an issue**.
- **Assigned to you** panel: one row per device — gradient icon tile, name, specs, asset tag + assigned date, status pill (Healthy / In repair), **warranty end with a bar of time left** (or "No warranty"), icon buttons Repair / Replace (tooltips). Panel action: Acknowledgement PDF.
- **Need something?** panel: four shortcuts (New accessory, Something's broken, Borrow a loaner, Return a device) and an IT desk strip (location, hours, email).
- Right column: **Open request** tracker (Submitted → Reviewed by IT → With vendor → Ready for pickup) and **Laptop refresh** (years used of a 4-year cycle as a timeline bar, eligible date, early-refresh rule).
- **Request history:** boxed table with Open / Closed / All tabs, stage progress and a details sheet.
- **Report an issue** drawer: device, repair or replacement, what's wrong, urgency, loaner toggle.


## Asset requests (IT admin)

> **Candidate r1 (X-27):** the stage flow below is illustrative. No asset approval chain is approved; the manager → IT → Finance trail is removed and nothing replaces it.

Same route as My assets, admin view (11-05). Header card with stats (open, awaiting review, with vendors, loaners out); three insight cards (requests per week, by type, resolution time vs SLA); requests table boxed with employee column, branch filter, stage progress; sheet actions follow the stage (Approve / Reject → Send to vendor → Mark ready for pickup → Close).

## IT assets & custody (IT admin)
- Header card with static stats; custody grid (who holds what, assignment and return dates, condition at handover).
- Assign / transfer / return drawers with a digital acknowledgement by the employee. Maintenance tickets.

## Asset inventory (IT admin)
- Header card with stats and tabs **Devices · Software licences · Vendors**; tables boxed.
- **Devices:** 412 records; device cell with type icon, tag, model, serial; status with sub-line; warranty as a timeline; branch, purchase date, value, vendor.
- **Software licences:** seats used/total (Udemy, Pluralsight, Claude Team…), renewal date.
- **Vendors:** contact, contracts, SLAs.

## Help desk (IT queue)
- Header card with stats; queue in a boxed table: ticket cell with category icon, SLA meter, priority, assignee, status with sub-line ("Waiting on requester" when blocked).
- Reply drawer; routing from Organisation › Lists › Help desk routing.
- IT approvals: see approvals.md (05-04).
