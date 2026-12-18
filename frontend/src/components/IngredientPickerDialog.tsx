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
import type { Ingredient, IngredientKind, OffCandidate, UsdaCandidate, WebCandidate } from '../types';

interface Props {
  ingredientName: string;
  kind?: IngredientKind;
  onResolved: (ingredient: Ingredient) => void;
  onScan: () => void;
  onClose: () => void;
}

const EMPTY = { caloriesPer100g: '', proteinPer100g: '', fatPer100g: '', carbsPer100g: '', saltPer100g: '' };
type Hit = { kind: 'off'; c: OffCandidate } | { kind: 'usda'; c: UsdaCandidate };

const FIELDS: [keyof typeof EMPTY, string][] = [
  ['caloriesPer100g', 'kcal'],
  ['fatPer100g', 'Fett (g)'],
  ['carbsPer100g', 'Kohlenhydrate (g)'],
  ['proteinPer100g', 'Eiweiß (g)'],
  ['saltPer100g', 'Salz (g)'],
];

// Shown for an ingredient that is not in our own DB yet: search Open Food Facts
// and USDA together, scan a barcode (Open Food Facts only), or enter the values
// by hand (optionally pre-filled with a web estimate). Whatever is chosen is stored under the ingredient name.
const fmt = (v: number | null, unit: string) => (v == null ? null : `${Math.round(v * 10) / 10} ${unit}`);

function offNutrition(c: OffCandidate): string {
  const parts = [
    fmt(c.caloriesPer100g, 'kcal'),
    fmt(c.fatPer100g, 'g Fett'),
    fmt(c.carbsPer100g, 'g KH'),
    fmt(c.proteinPer100g, 'g Eiweiß'),
  ].filter(Boolean);
  return parts.length ? `${parts.join(' · ')} je 100 g` : 'Keine Nährwerte hinterlegt';
}

export default function IngredientPickerDialog({ ingredientName, kind = 'ingredient', onResolved, onScan, onClose }: Props) {
  const isDish = kind === 'dish';
  // For a dish the online estimate (Manuell tab) is the natural first step.
  const [tab, setTab] = useState(isDish ? 1 : 0);
  const [query, setQuery] = useState(ingredientName);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<Hit[] | null>(null);
  const [webSource, setWebSource] = useState<WebCandidate | null>(null);
  const [estimateInfo, setEstimateInfo] = useState<string | null>(null);
  const [manual, setManual] = useState(EMPTY);
  const [fiber, setFiber] = useState('');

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

  // Open Food Facts and USDA are queried together; one failing source does not hide the other.
  const search = () => {
    const q = query.trim();
    if (!q) return;
    return run(async () => {
      const [off, usda] = await Promise.allSettled([ingredientsApi.searchOff(q), ingredientsApi.searchUsda(q)]);
      if (off.status === 'rejected' && usda.status === 'rejected') throw off.reason;
      const failed = [off.status === 'rejected' && 'Open Food Facts', usda.status === 'rejected' && 'USDA'].filter(Boolean);
      if (failed.length) setError(`${failed.join(' und ')} nicht erreichbar, es werden nur die anderen Treffer gezeigt.`);
      setResults([
        ...(off.status === 'fulfilled' ? off.value.map((c) => ({ kind: 'off' as const, c })) : []),
        ...(usda.status === 'fulfilled' ? usda.value.map((c) => ({ kind: 'usda' as const, c })) : []),
      ]);
    }, 'Suche fehlgeschlagen.');
  };

  const pickOff = (c: OffCandidate) =>
    run(async () => onResolved(await ingredientsApi.resolve(ingredientName, c.barcode, kind)), 'Produkt konnte nicht geladen werden.');

  const pickUsda = (c: UsdaCandidate) =>
    run(
      async () =>
        onResolved(await ingredientsApi.save(ingredientName, { ...c, source: 'usda', productName: c.originalName, kind })),
      'Speichern fehlgeschlagen.'
    );

  // Fills the manual fields with the average found on the web; stays editable.
  const estimate = () =>
    run(async () => {
      const [c] = await ingredientsApi.searchWeb(ingredientName);
      if (!c) throw new Error('Im Netz wurden keine brauchbaren Nährwerte gefunden.');
      setManual(Object.fromEntries(FIELDS.map(([k]) => [k, String(c[k])])) as typeof EMPTY);
      setEstimateInfo(`Richtwerte aus: ${c.sources.map((s) => new URL(s.url).hostname.replace(/^www\./, '')).join(', ')}`);
      setFiber(c.fiberPer100g != null ? String(c.fiberPer100g) : '');
      setWebSource(c);
    }, 'Schätzung fehlgeschlagen.');

  const manualValues = Object.fromEntries(
    FIELDS.map(([k]) => [k, Number(manual[k].replace(',', '.'))])
  ) as Record<keyof typeof EMPTY, number>;
  const fiberNum = fiber.trim() === '' ? null : Number(fiber.replace(',', '.'));
  const fiberOk = fiberNum === null || (Number.isFinite(fiberNum) && fiberNum >= 0);
  const manualValid = fiberOk && FIELDS.every(([k]) => manual[k].trim() !== '' && manualValues[k] >= 0);

  // Values taken over unchanged from the estimate keep their "web" origin.
  const saveManual = () =>
    run(async () => {
      const unchanged = webSource && FIELDS.every(([k]) => manualValues[k] === webSource[k]);
      onResolved(
        await ingredientsApi.save(
          ingredientName,
          unchanged
            ? { ...manualValues, fiberPer100g: fiberNum, source: 'web', sourceId: webSource.sourceId, productName: webSource.sources[0]?.title, kind }
            : { ...manualValues, fiberPer100g: fiberNum, source: 'manual', kind }
        )
      );
    }, 'Speichern fehlgeschlagen.');

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>Nährwerte für {isDish ? 'Gericht ' : ''}„{ingredientName}“</DialogTitle>
      <DialogContent>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
          „{ingredientName}“ ist noch nicht gespeichert. Die Auswahl wird gemerkt, beim nächsten Mal
          wird nichts mehr gefragt.{isDish && ' Tipp: „Werte schätzen“ ermittelt die Nährwerte online.'}
        </Typography>
        <Tabs value={tab} onChange={(_, v) => { setTab(v); setError(null); }} variant="fullWidth" sx={{ mb: 2 }}>
          <Tab label="Suchen" />
          <Tab label="Manuell" />
        </Tabs>
        {error && <Alert severity={results ? 'warning' : 'error'} sx={{ mb: 2 }}>{error}</Alert>}

        {tab === 0 && (
          <Stack spacing={1.5}>
            <Button variant="outlined" onClick={onScan} disabled={busy}>
              Barcode scannen
            </Button>
            <Box sx={{ display: 'flex', gap: 1 }}>
              <TextField
                size="small"
                label="Textsuche"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && search()}
                fullWidth
              />
              <Button variant="contained" onClick={search} disabled={busy || !query.trim()}>
                Suchen
              </Button>
            </Box>
            <Typography variant="caption" color="text.secondary">
              Durchsucht Open Food Facts (Produkte) und USDA (allgemeine Lebensmittel wie Ei, Zwiebel,
              Reis; Namen automatisch übersetzt). Der Barcode-Scan nutzt nur Open Food Facts.
            </Typography>
            {busy && <CircularProgress size={24} sx={{ alignSelf: 'center' }} />}
            {results && !busy && results.length === 0 && (
              <Typography color="text.secondary">Keine Treffer.</Typography>
            )}
            {results && (
              <List dense>
                {results.map((h) =>
                  h.kind === 'off' ? (
                    <ListItemButton key={`off-${h.c.barcode}`} onClick={() => pickOff(h.c)} disabled={busy}>
                      <ListItemAvatar>
                        <Avatar variant="rounded" src={h.c.imageUrl ?? undefined} alt="" sx={{ width: 56, height: 56, mr: 1.5 }}>
                          {h.c.name.charAt(0)}
                        </Avatar>
                      </ListItemAvatar>
                      <ListItemText
                        primary={h.c.name}
                        secondary={
                          <>
                            {['Open Food Facts', h.c.brand, h.c.barcode].filter(Boolean).join(' · ')}
                            <br />
                            {offNutrition(h.c)}
                          </>
                        }
                      />
                    </ListItemButton>
                  ) : (
                    <ListItemButton key={`usda-${h.c.sourceId}`} onClick={() => pickUsda(h.c)} disabled={busy}>
                      <ListItemText
                        primary={h.c.name}
                        secondary={
                          <>
                            USDA
                            <br />
                            {`${h.c.caloriesPer100g} kcal · ${h.c.fatPer100g} g Fett · ${h.c.carbsPer100g} g KH · ${h.c.proteinPer100g} g Eiweiß je 100 g`}
                          </>
                        }
                      />
                    </ListItemButton>
                  )
                )}
              </List>
            )}
          </Stack>
        )}

        {tab === 1 && (
          <Stack spacing={1.5}>
            <Button
              variant="outlined"
              onClick={estimate}
              disabled={busy}
              startIcon={busy ? <CircularProgress size={16} /> : undefined}
            >
              Werte schätzen
            </Button>
            <Typography variant="caption" color="text.secondary">
              {estimateInfo ??
                `Sucht im Web (DuckDuckGo) nach „${ingredientName}“ und trägt den Durchschnitt ein, z.B. für Gerichte wie „Döner“. Das kann einige Sekunden dauern.`}
            </Typography>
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
            <TextField
              size="small"
              label="Ballaststoffe (g, optional)"
              value={fiber}
              onChange={(e) => setFiber(e.target.value)}
              error={!fiberOk}
              slotProps={{ htmlInput: { inputMode: 'decimal' } }}
            />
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
