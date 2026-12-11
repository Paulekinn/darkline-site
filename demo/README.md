# Online-Demo der Liga

Eigenes Vercel-Projekt **darkline-demo** (Root Directory `demo`), getrennt von darklineperformance.de.
Es zeigt dieselbe Demo wie lokal `node scripts/liga-vorschau.js`: echte Seiten und echter Liga-Code,
erfundene Daten nur im Arbeitsspeicher, Supabase und Discord abgefangen.

- Zugang nur über `https://darkline-demo.vercel.app/?zugang=<DEMO_ZUGANG>`; der Browser merkt sich den Zugang 180 Tage.
- Zugang sperren: in Vercel unter darkline-demo → Settings → Environment Variables `DEMO_ZUGANG` ändern und neu bereitstellen. Alte Links und gemerkte Zugänge gelten dann nicht mehr.
- Die Daten setzen sich zurück, sobald Vercel die Funktion neu startet (z. B. nach längerer Pause).
- Jeder Push auf `main` aktualisiert die Demo mit.
