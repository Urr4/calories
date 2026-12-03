import { useEffect, useRef, useState } from 'react';
import { Alert, Autocomplete, Box, Button, CircularProgress, IconButton, Snackbar, Stack, TextField } from '@mui/material';
import DeleteIcon from '@mui/icons-material/Delete';
import { errorMessage, ingredientsApi, mealsApi } from '../api/client';
import type { BarcodeProduct, Ingredient, Meal, NutrientsPer100g, ParsedItem } from '../types';
import BarcodeScanDialog from './BarcodeScanDialog';
import BarcodeConfirmDialog from './BarcodeConfirmDialog';
import IngredientPickerDialog from './IngredientPickerDialog';

interface Pending {
  text: string;
  items: ParsedItem[];
}

interface Row {
  name: string;
  quantity: string;
}

interface Props {
  date: string;
  onSaved: (meal: Meal) => void;
}

// Free-text meal entry: the LLM splits the text into ingredients; each
// ingredient not yet in our own DB is picked once (Open Food Facts, barcode,
// USDA or manual values), then the meal is saved.
export default function MealInput({ date, onSaved }: Props) {
  const [text, setText] = useState('');
  const [product, setProduct] = useState<BarcodeProduct | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [manual, setManual] = useState(false);
  const [rows, setRows] = useState<Row[]>([{ name: '', quantity: '' }]);
  const [known, setKnown] = useState<Ingredient[]>([]);
  const [savedInfo, setSavedInfo] = useState<string | null>(null);
  // Blocks re-entry while a meal is being parsed or saved (double taps, repeated events).
  const inFlight = useRef(false);
  // Latest pending meal, so late/duplicate callbacks (e.g. a scanner firing twice) can't act on a stale one.
  const pendingRef = useRef<Pending | null>(null);

  // Stored ingredients, offered as suggestions in manual mode.
  useEffect(() => {
    if (manual) ingredientsApi.list().then(setKnown).catch(() => {});
  }, [manual]);

  const reset = () => {
    pendingRef.current = null;
    setPending(null);
    setScanError(null);
    setScanning(false);
  };

  // Saves the meal if every ingredient is resolved; otherwise waits for scans.
  const proceed = async (p: Pending) => {
    if (p.items.some((i) => !i.ingredient)) {
      pendingRef.current = p;
      setPending(p);
      return;
    }
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    try {
      const meal = await mealsApi.create({
        date,
        text: p.text,
        items: p.items.map((i) => ({ ingredientId: (i.ingredient as Ingredient).id, quantityG: i.quantityG, estimated: i.estimated })),
      });
      setText('');
      reset();
      setSavedInfo(`Eingetragen: ${meal.items.map((i) => `${i.estimated ? '~' : ''}${Math.round(i.quantityG)} g ${i.name}`).join(', ')}${meal.items.some((i) => i.estimated) ? ' (~ = Menge geschätzt)' : ''}`);
      onSaved(meal);
    } catch (err) {
      reset();
      setError(errorMessage(err, 'Mahlzeit konnte nicht gespeichert werden.'));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  const submit = async () => {
    if (!text.trim() || busy || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      const items = await mealsApi.parse(text.trim());
      setBusy(false);
      inFlight.current = false;
      await proceed({ text: text.trim(), items });
    } catch (err) {
      inFlight.current = false;
      setBusy(false);
      setError(errorMessage(err, 'Analyse fehlgeschlagen.'));
    }
  };

  const qty = (r: Row) => Number(r.quantity.replace(',', '.'));
  const rowValid = (r: Row) => r.name.trim() !== '' && qty(r) > 0;
  const manualReady = rows.some(rowValid) && rows.every((r) => rowValid(r) || (!r.name.trim() && !r.quantity.trim()));

  // Names that are not stored yet end up in the same picker as parsed meals.
  const submitManual = async () => {
    if (!manualReady || busy || inFlight.current) return;
    const filled = rows.filter(rowValid);
    const byName = new Map(known.map((k) => [k.name.toLowerCase(), k]));
    const items: ParsedItem[] = filled.map((r) => {
      const ing = byName.get(r.name.trim().toLowerCase()) ?? null;
      return { name: ing ? ing.name : r.name.trim(), quantityG: qty(r), ingredient: ing };
    });
    const text = filled.map((r) => `${qty(r)} g ${r.name.trim()}`).join(', ');
    await proceed({ text, items });
    setRows([{ name: '', quantity: '' }]);
    ingredientsApi.list().then(setKnown).catch(() => {});
  };

  const setRow = (i: number, patch: Partial<Row>) =>
    setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  const unresolvedIndex = pending ? pending.items.findIndex((i) => !i.ingredient) : -1;
  const current = pending && unresolvedIndex >= 0 ? pending.items[unresolvedIndex] : null;

  // Remembers the chosen ingredient for every occurrence of this name in the meal.
  const resolved = async (ingredient: Ingredient) => {
    const p = pendingRef.current;
    const cur = p?.items.find((i) => !i.ingredient);
    if (!p || !cur) return;
    const items = p.items.map((i) =>
      i.name.toLowerCase() === cur.name.toLowerCase() ? { ...i, ingredient } : i
    );
    setScanning(false);
    setScanError(null);
    await proceed({ ...p, items });
  };

  const handleBarcode = async (barcode: string) => {
    const cur = pendingRef.current?.items.find((i) => !i.ingredient);
    if (!cur || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setScanError(null);
    try {
      setProduct(await ingredientsApi.lookup(barcode));
    } catch (err) {
      setScanError(errorMessage(err, 'Barcode konnte nicht aufgelöst werden.'));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  const confirmProduct = async (values: NutrientsPer100g) => {
    const cur = pendingRef.current?.items.find((i) => !i.ingredient);
    if (!cur || !product || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setScanError(null);
    try {
      const ingredient = await ingredientsApi.save(cur.name, {
        ...values,
        source: 'openfoodfacts',
        sourceId: product.barcode,
        barcode: product.barcode,
        productName: product.name,
      });
      inFlight.current = false;
      setBusy(false);
      setProduct(null);
      await resolved(ingredient);
    } catch (err) {
      inFlight.current = false;
      setBusy(false);
      setScanError(errorMessage(err, 'Speichern fehlgeschlagen.'));
    }
  };

  return (
    <Box sx={{ p: 2 }}>
      <Stack spacing={1.5}>
        {error && <Alert severity="error" onClose={() => setError(null)}>{error}</Alert>}
        {manual ? (
          <>
            {rows.map((r, i) => (
              <Box key={i} sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
                <Autocomplete
                  freeSolo
                  fullWidth
                  size="small"
                  options={known.map((k) => k.name)}
                  inputValue={r.name}
                  onInputChange={(_, v) => setRow(i, { name: v })}
                  disabled={busy || !!pending}
                  renderInput={(params) => <TextField {...params} label="Zutat" />}
                />
                <TextField
                  size="small"
                  label="Menge (g)"
                  value={r.quantity}
                  onChange={(e) => setRow(i, { quantity: e.target.value })}
                  slotProps={{ htmlInput: { inputMode: 'decimal' } }}
                  sx={{ width: 110, flexShrink: 0 }}
                  disabled={busy || !!pending}
                />
                <IconButton
                  aria-label="Zeile entfernen"
                  disabled={rows.length === 1 || busy || !!pending}
                  onClick={() => setRows(rows.filter((_, j) => j !== i))}
                >
                  <DeleteIcon />
                </IconButton>
              </Box>
            ))}
            <Button onClick={() => setRows([...rows, { name: '', quantity: '' }])} disabled={busy || !!pending}>
              Weitere Zutat
            </Button>
            <Button
              variant="contained"
              size="large"
              onClick={submitManual}
              disabled={busy || !!pending || !manualReady}
            >
              Eintragen
            </Button>
          </>
        ) : (
          <>
            <TextField
              label="Was hast du gegessen?"
              placeholder="z.B. 50g Haferflocken mit 100ml 3.5% Milch"
              value={text}
              onChange={(e) => setText(e.target.value)}
              onFocus={() => void mealsApi.warmup()}
              multiline
              minRows={2}
              fullWidth
              disabled={busy || !!pending}
            />
            <Button
              variant="contained"
              size="large"
              onClick={submit}
              disabled={busy || !!pending || !text.trim()}
              startIcon={busy && !pending ? <CircularProgress size={18} color="inherit" /> : undefined}
            >
              Eintragen
            </Button>
          </>
        )}
        <Button size="small" onClick={() => setManual(!manual)} disabled={busy || !!pending}>
          {manual ? 'Freitext eintragen' : 'Manuell eintragen'}
        </Button>
      </Stack>
      {current && !scanning && (
        <IngredientPickerDialog
          key={current.name}
          ingredientName={current.name}
          onResolved={resolved}
          onScan={() => setScanning(true)}
          onClose={reset}
        />
      )}
      {current && scanning && product && (
        <BarcodeConfirmDialog
          product={product}
          ingredientName={current.name}
          busy={busy}
          error={scanError}
          onConfirm={confirmProduct}
          onRescan={() => { setProduct(null); setScanError(null); }}
        />
      )}
      {current && scanning && !product && (
        <BarcodeScanDialog
          key={current.name}
          open
          ingredientName={current.name}
          busy={busy}
          error={scanError}
          onDetected={handleBarcode}
          onClose={() => setScanning(false)}
        />
      )}
      <Snackbar open={!!savedInfo} autoHideDuration={6000} onClose={() => setSavedInfo(null)}>
        <Alert severity="success" variant="filled" onClose={() => setSavedInfo(null)} sx={{ width: '100%' }}>
          {savedInfo}
        </Alert>
      </Snackbar>
    </Box>
  );
}
