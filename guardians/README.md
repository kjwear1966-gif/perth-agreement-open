# Guardians: each Guardian's own public platform

Guardians do not guard what humanity thinks. They guard humanity's opportunity to think freely, fairly and equally.

Each Guardian has its own page at `https://theperthagreement.com/guardians/<name>`. A Guardian can be a university, a research group or a student group. What it sends us is published there **word for word**, in any language.

## Where entries are kept

- Every entry is a file in this folder: `guardians/<name>/<number>-<date>.md`, or the document the Guardian sent, stored under `guardians/<name>/`.
- `guardians/LEDGER.csv` lists every entry with its SHA-256 fingerprint. New lines are only ever added at the end.
- The fingerprint is the SHA-256 of that published file, exactly as stored: the words from the email, or the attached document. If both are sent, each is stored as its own file, with its own fingerprint.
- `guardians/registry.json` lists the confirmed Guardians. A university is listed only with its authorisation. It is empty until the first Guardian is confirmed. The public list is shown from 20 December 2026.
- `guardians/sample/` is a sample only. Sample University is an example, not a participating Guardian.

## Entries stay in the public record

- We do not edit, shorten, translate or otherwise alter an entry. We never publish an altered version.
- Entries stay in the public record. A Guardian may publish an updated version at any time. The earlier entry stays visible, with its own fingerprint.
- Git keeps a public history of every change to this repository.
- Each entry's fingerprint is shown on its page. Change one letter and the fingerprint changes completely.
- Anyone can keep a copy (a clone or a fork). If an entry were later changed, the copy and the fingerprint would prove it. Keeping your own copy is the strongest protection.

Honest limit: the custodian controls this repository and the website, so nothing here makes an edit technically impossible. What it does is make any edit visible to anyone who keeps a copy.

## Check an entry yourself

```bash
git clone https://github.com/kjwear1966-gif/perth-agreement-open
cd perth-agreement-open
sha256sum guardians/sample/0001-2026-12-05.md   # must match LEDGER.csv and the page
git log --follow -- guardians/sample/0001-2026-12-05.md   # every change, ever
```

## How a Guardian publishes

1. Email contact@theperthagreement.com from the address you used to say yes, with the subject "Guardian publication".
2. Write your contribution in the email, or attach a document, in any language.
3. We confirm with you, by replying to your original yes, that it really came from you.
4. The custodian's assistant aims to publish it word for word within seven days, with its fingerprint.
5. We email you the public link and the fingerprint, so you can check it yourself. Keep that email. If the page ever stops matching the fingerprint, you will know it was changed.

If we cannot publish something, for example because it is unlawful or contains someone's personal details, we will tell you why. We never publish an altered version.

No fees. No approval of your opinions. No obligation to endorse The Perth Agreement.
