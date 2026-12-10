# English and Tamil coverage (candidate r1)

**Approved position (NFR-008):**
- the UI is in English and translation-ready;
- Tamil text must render correctly in Noto Sans Tamil;
- **full Tamil localisation is not approved.**

The candidate therefore supplies:

1. **English string inventory:** `LOCALISATION-STRINGS.csv`, generated from the 21 candidate prototypes (regenerated in the final refinement). It has 899 unique strings: 688 UI text, 195 sample data and 16 permission or audit codes. Codes and sample data are never translated. Every UI string has `tamil = not approved`; **no Tamil translation is provided or implied.**
2. **Tamil rendering check:** Tamil-script names (அனிதா ஜோசப், சுப்பிரமணியன் வேங்கடராமன் கிருஷ்ணமூர்த்தி) render through the Inter → Noto Sans Tamil fallback in 04-04-c1, 04-05-c1 and the worst-case page, at 1440 and 390px, in light and dark themes. Results:
   - glyphs render with no missing-glyph boxes;
   - vowel signs and conjuncts are intact;
   - the 20px line height does not clip.
3. **Translation-readiness rules** for Prompt 07 and 08:
   - no text in images;
   - buttons size to their content;
   - tab rows scroll;
   - pills and tags wrap at 390px;
   - plural forms come from `Intl.PluralRules`;
   - dates and numbers come from `Intl` with `en-IN`.
   - Tamil strings run about 30–60% longer than English. The worst-case page shows the layout holds at that length.

**Open (owner):** whether and when Tamil UI localisation is approved (KNOWN-GAPS E6). Until then, Tamil appears only in user data.
