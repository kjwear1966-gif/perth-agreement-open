/** Recommended retention for Contact reply addresses collected after email became optional.

This is not enforced. Nothing in the Contact save path deletes, nulls, or rewrites
an address. Existing correspondence, consent records, and older email values stay
as they are. The public form does not promise a deletion date.

A later job could set email to null only when all of these are true:
- the row is a Contact message, not other correspondence
- created_at is older than 90 days
- publication_permission is still false
- status is still new (no reply and no ongoing exchange has been marked)
- no operator hold is recorded

That job needs its own hold flag before it can tell an exception from an ordinary
row. It is not part of this change. Exceptions to any future 90-day limit:
ongoing correspondence, a recorded consent or publication decision, and an
operator hold.
*/
export const CONTACT_REPLY_ADDRESS_RETENTION = {
  enforced: false,
  recommended_days: 90,
  applies_to: 'newly collected contact_messages.email values',
  public_promise: false,
  do_not_change: [
    'existing contact_messages rows',
    'consent and publication_permission records',
    'older email values already stored'
  ],
  exceptions: [
    'ongoing correspondence',
    'recorded consent or publication decision',
    'operator hold'
  ]
};
