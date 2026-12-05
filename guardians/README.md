# Guardians: each university's own public platform

Guardians would not guard what humanity thinks. They would guard humanity's chance to think freely, fairly and equally.

Each Guardian university has its own page at `https://theperthagreement.com/guardians/<name>`. What it sends us is published there **word for word**.

## Where entries are kept

- Every entry is a file in this folder: `guardians/<name>/<number>-<date>.md` (or the file the Guardian sent).
- `guardians/LEDGER.csv` lists every entry with its SHA-256 fingerprint. New lines are only ever added at the end.
- `guardians/registry.json` lists the confirmed Guardians. It is empty until the first university is confirmed. The public list is shown from 20 December 2026.
- `guardians/sample/` is a sample only. Sample University is not a real Guardian.

## Why an edit or removal would show

- Git keeps a public history of every change to this repository.
- Each entry's fingerprint is shown on its page. Change one letter and the fingerprint changes completely.
- Anyone can keep a copy (a clone or a fork). If an entry were later changed or removed, the copy would prove it.

Honest limit: the custodian controls this repository and the website, so nothing here makes an edit technically impossible. What it does is make any edit or removal visible to anyone who keeps a copy. Guardians are encouraged to keep their own copy.

## Check an entry yourself

```bash
git clone https://github.com/kjwear1966-gif/perth-agreement-open
cd perth-agreement-open
sha256sum guardians/sample/0001-2026-12-05.md   # must match LEDGER.csv and the page
git log --follow -- guardians/sample/0001-2026-12-05.md   # every change, ever
```

## How a Guardian publishes

1. Email contact@theperthagreement.com from the address you used to say yes, with the subject "Guardian publication".
2. Put your words in the email, or attach a file.
3. The custodian's assistant publishes it word for word, with its fingerprint. We aim to do this within 7 days.
4. We reply with the link and the fingerprint, so you can check it.

We do not edit, shorten or translate an entry. If a Guardian asks us to remove its own entry, the removal is recorded in this history and in LEDGER.csv with the reason.
