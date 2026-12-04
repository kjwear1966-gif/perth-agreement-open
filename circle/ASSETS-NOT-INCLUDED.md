# Assets not included in this release

The public release leaves out binary assets: The Perth Agreement's emblem, seal and certificate backgrounds (branding,
not licensed with the code) and the font files used to print certificates (they are SIL Open Font License fonts
that can be downloaded from their own projects: Inter, Newsreader, Noto Serif, Noto Sans SC / Arabic / Devanagari).

The code reads them from `lib/circles/assets/` when it makes a certificate or an email. Put your own files there, using
the same file names, to run those parts. Tests that need them stop with the message `missing asset <name>`.
Everything to do with rooms, voting and ranking runs without them.
