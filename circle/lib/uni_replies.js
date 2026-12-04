// University replies received privately at contact@ that are NOT in the outreach_log table. Names stay private:
// each entry is sha256(lower-case university name), so /api/outreach can count unique universities without double counting
// if one of them is later also logged as a published reply row. Basis (verified in Gmail, 1 Dec 2026 AWST): 2 personal replies.
// The 2 system acknowledgements are reply rows in outreach_log and are counted there (Kevin, 1 Dec 2026: an acknowledgement is a reply).
// Total shown publicly: "Replies from universities so far: 4." Private record: tracker.csv and notes/pa110b.txt.
export const UNI_REPLIES_PRIVATE={keys:['977430a4473aa4b05cfe59d573e67d968d748b823ccc67ac120f90a1b59e6924','132531355f558bd473fb58dd67b4c3d57838a139c40558f54121243f68147cee'],as_of:'2026-12-01'};
