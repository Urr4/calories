import { useState } from 'react';
import {
  Alert,
  Avatar,
  Box,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  List,
  ListItemAvatar,
  ListItemButton,
  ListItemText,
  Stack,
  Tab,
  Tabs,
  TextField,
  Typography,
} from '@mui/material';
import { errorMessage, ingredientsApi } from '../api/client';
import type { Ingredient, OffCandidate, UsdaCandidate, WebCandidate } from '../types';

interface Props {
  ingredientName: string;
  onResolved: (ingredient: Ingredient) => void;
  onScan: () => void;
  onClose: () => void;
}

const EMPTY = { caloriesPer100g: '', proteinPer100g: '', fatPer100g: '', carbsPer100g: '', saltPer100g: '' };
const FIELDS: [keyof typeof EMPTY, string][] = [
  ['caloriesPer100g', 'kcal'],
  ['proteinPer100g', 'Eiweiß (g)'],
  ['fatPer100g', 'Fett (g)'],
  ['carbsPer100g', 'Kohlenhydrate (g)'],
  ['saltPer100g', 'Salz (g)'],
];

// Shown for an ingredient that is not in our own DB yet: pick a product from
// Open Food Facts (search or barcode), a generic food from USDA, or enter the
// values by hand. Whatever is chosen is stored under the ingredient name.
const fmt = (v: number | null, unit: string) => (v == null ? null : `${Math.round(v * 10) / 10} ${unit}`);

function offNutrition(c: OffCandidate): string {
  const parts = [
    fmt(c.caloriesPer100g, 'kcal'),
    fmt(c.proteinPer100g, 'g Eiweiß'),
    fmt(c.fatPer100g, 'g Fett'),
    fmt(c.carbsPer100g, 'g KH'),
  ].filter(Boolean);
  return parts.length ? `${parts.join(' · ')} je 100 g` : 'Keine Nährwerte hinterlegt';
}

export default function IngredientPickerDialog({ ingredientName, onResolved, onScan, onClose }: Props) {
  const [tab, setTab] = useState(0);
  const [query, setQuery] = useState(ingredientName);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [off, setOff] = useState<OffCandidate[] | null>(null);
  const [usda, setUsda] = useState<UsdaCandidate[] | null>(null);
  const [web, setWeb] = useState<WebCandidate[] | null>(null);
  const [manual, setManual] = useState(EMPTY);

  const run = async (fn: () => Promise<void>, fallback: string) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(errorMessage(err, fallback));
    } finally {
      setBusy(false);
    }
  };

  const search = () => {
    const q = query.trim();
    if (!q) return;
    if (tab === 0) return run(async () => setOff(await ingredientsApi.searchOff(q)), 'Suche fehlgeschlagen.');
    if (tab === 1) return run(async () => setUsda(await ingredientsApi.searchUsda(q)), 'Suche fehlgeschlagen.');
    return run(async () => setWeb(await ingredientsApi.searchWeb(q)), 'Online-Suche fehlgeschlagen.');
  };

  const pickOff = (c: OffCandidate) =>
    run(async () => onResolved(await ingredientsApi.resolve(ingredientName, c.barcode)), 'Produkt konnte nicht geladen werden.');

  const pickUsda = (c: UsdaCandidate) =>
    run(
      async () =>
        onResolved(await ingredientsApi.save(ingredientName, { ...c, source: 'usda', productName: c.originalName })),
      'Speichern fehlgeschlagen.'
    );

  const pickWeb = (c: WebCandidate) =>
    run(
      async () =>
        onResolved(await ingredientsApi.save(ingredientName, { ...c, source: 'web', productName: c.sources[0]?.title })),
      'Speichern fehlgeschlagen.'
    );

  const manualValues = Object.fromEntries(
    FIELDS.map(([k]) => [k, Number(manual[k].replace(',', '.'))])
  ) as Record<keyof typeof EMPTY, number>;
  const manualValid = FIELDS.every(([k]) => manual[k].trim() !== '' && manualValues[k] >= 0);

  const saveManual = () =>
    run(async () => onResolved(await ingredientsApi.save(ingredientName, { ...manualValues, source: 'manual' })), 'Speichern fehlgeschlagen.');

  const results = tab === 0 ? off : tab === 1 ? usda : web;

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>Nährwerte für „{ingredientName}“</DialogTitle>
      <DialogContent>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
          „{ingredientName}“ ist noch nicht gespeichert. Die Auswahl wird gemerkt, beim nächsten Mal
          wird nichts mehr gefragt.
        </Typography>
        <Tabs value={tab} onChange={(_, v) => { setTab(v); setError(null); }} variant="fullWidth" sx={{ mb: 2 }}>
          <Tab label="Open Food Facts" />
          <Tab label="USDA" />
          <Tab label="Online suchen" />
          <Tab label="Manuell" />
        </Tabs>
        {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}

        {tab < 3 && (
          <Stack spacing={1.5}>
            <Box sx={{ display: 'flex', gap: 1 }}>
              <TextField
                size="small"
                label="Suche"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && search()}
                fullWidth
              />
              <Button variant="contained" onClick={search} disabled={busy || !query.trim()}>
                Suchen
              </Button>
            </Box>
            {tab === 0 && (
              <Button variant="outlined" onClick={onScan} disabled={busy}>
                Barcode scannen
              </Button>
            )}
            {tab === 1 && (
              <Typography variant="caption" color="text.secondary">
                Allgemeine Lebensmittel (z.B. Ei, Zwiebel, Reis), Namen automatisch übersetzt.
              </Typography>
            )}
            {tab === 2 && (
              <Typography variant="caption" color="text.secondary">
                Durchsucht das Web (DuckDuckGo) und bildet aus den Treffern Durchschnittswerte, z.B. für
                Gerichte wie „Döner“. Das kann einige Sekunden dauern; die Werte sind Richtwerte.
              </Typography>
            )}
            {busy && <CircularProgress size={24} sx={{ alignSelf: 'center' }} />}
            {results && !busy && results.length === 0 && (
              <Typography color="text.secondary">Keine Treffer.</Typography>
            )}
            {results && (
              <List dense>
                {tab === 0
                  ? (results as OffCandidate[]).map((c) => (
                      <ListItemButton key={c.barcode} onClick={() => pickOff(c)} disabled={busy}>
                        <ListItemAvatar>
                          <Avatar variant="rounded" src={c.imageUrl ?? undefined} alt="" sx={{ width: 56, height: 56, mr: 1.5 }}>
                            {c.name.charAt(0)}
                          </Avatar>
                        </ListItemAvatar>
                        <ListItemText
                          primary={c.name}
                          secondary={
                            <>
                              {[c.brand, c.barcode].filter(Boolean).join(' · ')}
                              <br />
                              {offNutrition(c)}
                            </>
                          }
                        />
                      </ListItemButton>
                    ))
                  : tab === 2
                  ? (results as WebCandidate[]).map((c) => (
                      <ListItemButton key={c.sourceId} onClick={() => pickWeb(c)} disabled={busy} alignItems="flex-start">
                        <ListItemText
                          primary={`${c.name} (Durchschnitt)`}
                          secondary={
                            <>
                              {`${c.caloriesPer100g} kcal · ${c.proteinPer100g} g Eiweiß · ${c.fatPer100g} g Fett · ${c.carbsPer100g} g KH · ${c.saltPer100g} g Salz je 100 g`}
                              <br />
                              {`Quellen: ${c.sources.map((s) => new URL(s.url).hostname.replace(/^www\./, '')).join(', ')}`}
                            </>
                          }
                        />
                      </ListItemButton>
                    ))
                  : (results as UsdaCandidate[]).map((c) => (
                      <ListItemButton key={c.sourceId} onClick={() => pickUsda(c)} disabled={busy}>
                        <ListItemText
                          primary={c.name}
                          secondary={`${c.caloriesPer100g} kcal · ${c.proteinPer100g} g Eiweiß · ${c.fatPer100g} g Fett · ${c.carbsPer100g} g KH je 100 g`}
                        />
                      </ListItemButton>
                    ))}
              </List>
            )}
          </Stack>
        )}

        {tab === 3 && (
          <Stack spacing={1.5}>
            <Typography variant="body2" color="text.secondary">Werte je 100 g:</Typography>
            {FIELDS.map(([k, label]) => (
              <TextField
                key={k}
                size="small"
                label={label}
                value={manual[k]}
                onChange={(e) => setManual({ ...manual, [k]: e.target.value })}
                slotProps={{ htmlInput: { inputMode: 'decimal' } }}
              />
            ))}
            <Button variant="contained" onClick={saveManual} disabled={busy || !manualValid}>
              Speichern
            </Button>
          </Stack>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Abbrechen</Button>
      </DialogActions>
    </Dialog>
  );
}
