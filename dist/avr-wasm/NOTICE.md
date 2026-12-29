# avr-toolchain-wasm 1.1.0

Built by https://github.com/repath-sim/avr-toolchain-wasm from the sources in
`avr-toolchain-wasm-1.1.0-source.tar`, published with this release, with Emscripten 3.1.74.

| Component | Version | Licence | In |
| --- | --- | --- | --- |
| GCC, Arduino `7.3.0-atmel3.6.1-arduino7` | 7.3.0, Atmel 3.6.1 | GPL-3.0-or-later; libgcc with the GCC Runtime Library Exception | tools/, install*.tar |
| GNU binutils, Atmel | 2.26, Atmel 3.6.1 | GPL-3.0-or-later | tools/ |
| avr-libc, Atmel | 2.0.0, Atmel 3.6.1 | BSD-3-Clause | install*.tar |
| GMP, MPFR, MPC | 6.1.0, 3.1.4, 1.0.3 | LGPL-3.0-or-later | tools/ (linked in) |
| Arduino AVR core (arduino:avr) | 1.8.6 | LGPL-2.1-or-later | arduino*.tar |
| Servo | 1.3.0 | LGPL-2.1-or-later | arduino.tar |
| Build scripts, patches, runtime/ | 1.1.0 | GPL-3.0-or-later | runtime/, the source tar |

The source tar holds every archive the build fetched, unchanged (their
SHA-256 sums are in `sources.sha256`), and this repository at the commit the
release was built from: the build scripts and the patches applied.
