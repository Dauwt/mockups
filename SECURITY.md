# Security

mockups runs on your computer, serves files and shows HTML pages that agents wrote. How it protects you is in
[docs/CONTRACT.md, section 12](docs/CONTRACT.md#12-security).

## Reporting a problem

Please don't open a public issue. Use **Security → Report a vulnerability** on GitHub, which only the maintainer can read.
Say what an attacker could do, and how to reproduce it. You will get an answer as soon as possible, usually within a week.

Things that matter most: a mockup that reaches the app, its token, your feedback or another set; a website that can read
or change something in the app; a path that leaves the library.

## What to know

- Fixes go into the latest release only.
- With `--lan`, everyone on your network can look at every design. Leave it off on networks you don't trust.
