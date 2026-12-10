# Package scan (2026-12-08)
Each tarball fetched with `npm pack <name>@<v>` into its own empty folder under /private/tmp/claude-501/scaf/, package.json read for install/preinstall/postinstall/prepare scripts. Installed with `npm install --ignore-scripts`.

| package | version | licence | tarball integrity (npm dist.integrity) | install scripts |
|---|---|---|---|---|
| three | 0.187.0 | MIT | sha512-Qiu7R+Cmh8CstZsY1uJOSWnVlfo7ZtNLV7mF8Jltk3LB3AtDu9cRZlcnRKkAk8Y4z6KKw35z7Y7Urd7jWY8etA== | none |
| jolt-physics | 1.1.2 | MIT | sha512-rkwIYyagu1O7Kl4LbeUcfoYDKAHXcBl6KuJEXjGLcPWTrWO81sCB5IOMnMkiIjpgr+HnVqcAySAKnYlVW5mKXg== | none |
| three.quarks | 0.18.0 | MIT | sha512-Pp7TUHyIA6esrV/YVDma5dLn1lfGNd8rGW2usk9lRNZ7kRTT9aUlfVulwYhlHwHgwEWNL3ONQULK5XeMfTthHA== | `prepare: husky` (dev-only git hook, does not run for a dependency install; --ignore-scripts anyway) |
| postprocessing | 6.39.6 | Zlib | sha512-HIVhnU8R9tF2YBMXOF2x+TKt3ia+caSHGsycSqrfkd426vH/jwm7w19YQCWsA8jMQJXvAsniLYMiJaNugxUFtA== | none |
| fastnoise-lite | 1.1.1 | MIT | sha512-3XEk16gmVq1HUL0+BdoR+/wD/tfB6VQjpliqQ7rSSE2omh23wrJGidQ5Mfr4mECCUtBGtcEov44BGIyVqs+U4w== | none |
| zzfx | 1.4.0 | MIT | sha512-yV/7JnIBPThWh/ZLVZLlmadms5bHQQeoWKKA+DafX4554FHypsop1BQrDHhsf2xxXweUmwjWrnpiB42uBGyGlQ== | none |
| vite (dev) | 8.4.2 | MIT | sha512-d4dCHvfwICKgIMhjM/z7jeDck0b8i/Wx+gXXKNPeJ/kWiwssd8b0euHVSV1AXPJfnT/WcTIaxsueWBemexUpzw== | none |
| playwright (dev, test only) | 1.65.2 | Apache-2.0 | sha512-Bfg9lfUnqknFzjWrvz2GMckl656TWYwDHiR+T8MQK1V+Sp1D+ODuxpcsnMQ31BYH+LBiKs6kXRMInesqO8F41w== | none |

Compatibility: three.quarks 0.18.0 peer `three >=0.182.0`; postprocessing 6.39.6 peer `three >= 0.168.0 < 0.188.0`; so three 0.187.0 (the newest inside both).

Identity: fastnoise-lite repository is github.com/Auburn/FastNoiseLite (official JS port, header "Copyright(c) 2023 Jordan Peck", MIT). zzfx repository is github.com/KilledByAPixel/ZzFX (MIT).

Odd: fastnoise-lite ships no LICENSE file; its MIT text is in the header of FastNoiseLite.js, copied to vendor/licenses/fastnoise-lite-LICENSE. Transitive deps of vite 8 (rolldown, lightningcss, postcss, picomatch, tinyglobby) and three.quarks (quarks.core) were installed with scripts off; they are not individually scanned here. Playwright is test-only and never enters the game bundle.
