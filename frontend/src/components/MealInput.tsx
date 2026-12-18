import { useEffect, useRef, useState } from 'react';
import {
  Alert, Autocomplete, Box, Button, CircularProgress, IconButton, Snackbar, Stack, TextField, ToggleButton, ToggleButtonGroup,
} from '@mui/material';
import DeleteIcon from '@mui/icons-material/Delete';
import PhotoCameraIcon from '@mui/icons-material/PhotoCamera';
import { errorMessage, ingredientsApi, mealsApi, plateApi } from '../api/client';
import type { BarcodeProduct, Ingredient, Meal, NutrientsPer100g, ParsedItem, PlateEstimate, PlateFeedbackRow } from '../types';
import BarcodeScanDialog from './BarcodeScanDialog';
import BarcodeConfirmDialog from './BarcodeConfirmDialog';
import IngredientPickerDialog from './IngredientPickerDialog';
import FiberDialog from './FiberDialog';
import SpeculateDialog from './SpeculateDialog';
import MealSuggestDialog from './MealSuggestDialog';
import PlateReviewDialog, { type ReviewedRow } from './PlateReviewDialog';

// Downscales a photo so the upload stays small (max 1024 px, JPEG).
async function resizeImage(file: File, max = 896): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.8);
}

interface Pending {
  text: string;
  items: ParsedItem[];
  kind: 'ingredients' | 'dish';
}

interface Row {
  name: string;
  quantity: string;
}

interface Props {
  date: string;
  onSaved: (meal: Meal) => void;
}

// A switch selects what is entered: an ingredient list (default) or a finished
// dish. A dish is looked up as a whole (stored under its name with its own
// nutrition values, so home-cooked and restaurant "Schnitzel mit Pommes" can
// differ); if unknown, its values are estimated online or entered by hand.
//
// Free-text meal entry: the LLM splits the text into ingredients; each
// ingredient not yet in our own DB is picked once (Open Food Facts, barcode,
// USDA or manual values), then the meal is saved.
export default function MealInput({ date, onSaved }: Props) {
  const [text, setText] = useState('');
  const [mode, setMode] = useState<'ingredients' | 'dish' | 'photo'>('ingredients');
  const [plate, setPlate] = useState<PlateEstimate | null>(null);
  const [plateHint, setPlateHint] = useState('');
  const plateImage = useRef('');
  const [plateKnown, setPlateKnown] = useState<Ingredient[]>([]);
  const [portionG, setPortionG] = useState('400');
  const [product, setProduct] = useState<BarcodeProduct | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [manual, setManual] = useState(false);
  const [rows, setRows] = useState<Row[]>([{ name: '', quantity: '' }]);
  const [known, setKnown] = useState<Ingredient[]>([]);
  const [suggestOpen, setSuggestOpen] = useState(false);
  const [savedInfo, setSavedInfo] = useState<string | null>(null);
  const [fiberAsk, setFiberAsk] = useState<{ p: Pending; ingredient: Ingredient } | null>(null);
  const skippedFiber = useRef(new Set<string>());
  const [speculation, setSpeculation] = useState<ParsedItem[] | null>(null);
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
    const missingFiber = p.items.find(
      (i) => i.ingredient && i.ingredient.fiberPer100g == null && !skippedFiber.current.has(i.ingredient.id)
    )?.ingredient;
    if (missingFiber) {
      setFiberAsk({ p, ingredient: missingFiber });
      return;
    }
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    try {
      const meal = await mealsApi.create({
        date,
        text: p.text,
        kind: p.kind,
        items: p.items.map((i) => ({ ingredientId: (i.ingredient as Ingredient).id, quantityG: i.quantityG, estimated: i.estimated, state: i.state, unit: i.unit, unitCount: i.count })),
      });
      setText('');
      reset();
      setSavedInfo(`Eingetragen: ${meal.items.map((i) => `${i.estimated ? '~' : ''}${Math.round(i.quantityG)} g ${i.name}`).join(', ')}${meal.items.some((i) => i.estimated) ? ' (~ = Menge geschätzt)' : ''}${p.items.filter((i) => i.unitNote).map((i) => `\n${i.name}: ${i.unitNote}`).join('')}${meal.items.filter((i) => i.note).map((i) => `\n${i.name}: ${i.note}`).join('')}`);
      onSaved(meal);
    } catch (err) {
      reset();
      setError(errorMessage(err, 'Mahlzeit konnte nicht gespeichert werden.'));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  const fiberDone = (ingredient: Ingredient | null) => {
    if (!fiberAsk) return;
    const { p, ingredient: asked } = fiberAsk;
    setFiberAsk(null);
    if (!ingredient) skippedFiber.current.add(asked.id);
    void proceed(
      ingredient ? { ...p, items: p.items.map((i) => (i.ingredient?.id === ingredient.id ? { ...i, ingredient } : i)) } : p
    );
  };

  const speculate = async () => {
    if (!text.trim() || busy || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      setSpeculation(await mealsApi.parse(text.trim()));
    } catch (err) {
      setError(errorMessage(err, 'Analyse fehlgeschlagen.'));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  const enterSpeculation = () => {
    const items = speculation;
    setSpeculation(null);
    if (items) void proceed({ text: text.trim(), items, kind: 'ingredients' });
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
      await proceed({ text: text.trim(), items, kind: 'ingredients' });
    } catch (err) {
      inFlight.current = false;
      setBusy(false);
      setError(errorMessage(err, 'Analyse fehlgeschlagen.'));
    }
  };

  const reestimatePlate = async (hint: string) => {
    try {
      const next = await plateApi.estimate(plateImage.current, hint);
      setPlateHint(hint);
      setPlate(next);
    } catch (err) {
      throw new Error(errorMessage(err, 'Neu schätzen fehlgeschlagen.'));
    }
  };

  const choosePhoto = async (file: File | undefined) => {
    if (!file || busy || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      const [image, known] = await Promise.all([resizeImage(file), ingredientsApi.list('', 'ingredient')]);
      setPlateKnown(known);
      plateImage.current = image;
      setPlate(await plateApi.estimate(image, plateHint.trim()));
    } catch (err) {
      setError(errorMessage(err, 'Foto konnte nicht ausgewertet werden.'));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  // Sends the corrections back (best effort) and enters the reviewed list like a normal meal.
  const confirmPlate = async (reviewed: ReviewedRow[], feedback: PlateFeedbackRow[]) => {
    if (!plate) return;
    const estimateId = plate.estimateId;
    const byName = new Map(plateKnown.map((k) => [k.name.toLowerCase(), k]));
    const items: ParsedItem[] = reviewed.map((r) => {
      const ing = byName.get(r.name.toLowerCase()) ?? null;
      return { name: ing ? ing.name : r.name, quantityG: r.quantityG, estimated: true, ingredient: ing };
    });
    const text = `Teller (Foto): ${reviewed.map((r) => `${Math.round(r.quantityG)} g ${r.name}`).join(', ')}`;
    setPlate(null);
    plateApi.feedback(estimateId, feedback).catch(() => {});
    await proceed({ text, items, kind: 'ingredients' });
  };

  const dishPortion = Number(portionG.replace(',', '.'));

  const submitDish = async () => {
    if (!text.trim() || !(dishPortion > 0) || busy || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      const { name, dish } = await mealsApi.dishLookup(text.trim());
      setBusy(false);
      inFlight.current = false;
      await proceed({ text: name, kind: 'dish', items: [{ name, quantityG: dishPortion, ingredient: dish }] });
    } catch (err) {
      inFlight.current = false;
      setBusy(false);
      setError(errorMessage(err, 'Gericht konnte nicht geprüft werden.'));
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
    await proceed({ text, items, kind: 'ingredients' });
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

  const confirmProduct = async (values: NutrientsPer100g & { fiberPer100g?: number | null }) => {
    const cur = pendingRef.current?.items.find((i) => !i.ingredient);
    if (!cur || !product || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setScanError(null);
    try {
      const ingredient = await ingredientsApi.save(cur.name, {
        ...values,
        kind: pendingRef.current?.kind === 'dish' ? 'dish' : 'ingredient',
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
        <ToggleButtonGroup
          exclusive
          fullWidth
          size="small"
          value={mode}
          onChange={(_, v) => v && setMode(v)}
          disabled={busy || !!pending}
        >
          <ToggleButton value="ingredients">Zutatenliste</ToggleButton>
          <ToggleButton value="dish">Gericht</ToggleButton>
          <ToggleButton value="photo">Foto</ToggleButton>
        </ToggleButtonGroup>
        {mode === 'photo' ? (
          <>
            <Alert severity="info">
              Lege beim Foto deine Hand (flach, Finger ausgestreckt) neben den Teller. Ihre Länge aus der Ich-Config
              dient als Größenreferenz für die Mengenschätzung.
            </Alert>
            <TextField
              size="small"
              multiline
              label="Beschreibung (optional)"
              placeholder="z.B. Schnitzel 200 g, Kartoffelpüree, Möhren und Soße"
              value={plateHint}
              onChange={(e) => setPlateHint(e.target.value)}
              helperText="Was ist auf dem Teller? Mengen kannst du angeben, musst du aber nicht."
              disabled={busy || !!pending}
            />
            <Button
              variant="contained"
              size="large"
              component="label"
              disabled={busy || !!pending}
              startIcon={busy && !pending ? <CircularProgress size={18} color="inherit" /> : <PhotoCameraIcon />}
            >
              {busy && !pending ? 'Teller wird ausgewertet …' : 'Teller fotografieren'}
              <input
                hidden
                type="file"
                accept="image/*"
                capture="environment"
                onChange={(e) => {
                  void choosePhoto(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
            </Button>
          </>
        ) : mode === 'dish' ? (
          <>
            <TextField
              label="Welches Gericht hast du gegessen?"
              placeholder="z.B. Schnitzel mit Pommes Mayo"
              value={text}
              onChange={(e) => setText(e.target.value)}
              fullWidth
              disabled={busy || !!pending}
            />
            <TextField
              size="small"
              label="Portion (g)"
              value={portionG}
              onChange={(e) => setPortionG(e.target.value)}
              slotProps={{ htmlInput: { inputMode: 'decimal' } }}
              disabled={busy || !!pending}
            />
            <Button
              variant="contained"
              size="large"
              onClick={submitDish}
              disabled={busy || !!pending || !text.trim() || !(dishPortion > 0)}
              startIcon={busy && !pending ? <CircularProgress size={18} color="inherit" /> : undefined}
            >
              Eintragen
            </Button>
          </>
        ) : manual ? (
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
            <Box sx={{ display: 'flex', gap: 1 }}>
              <Button
                variant="outlined"
                size="large"
                onClick={speculate}
                disabled={busy || !!pending || !text.trim()}
                sx={{ flex: 1 }}
              >
                Spekulier
              </Button>
              <Button
                variant="contained"
                size="large"
                onClick={submit}
                disabled={busy || !!pending || !text.trim()}
                startIcon={busy && !pending ? <CircularProgress size={18} color="inherit" /> : undefined}
                sx={{ flex: 2 }}
              >
                Eintragen
              </Button>
            </Box>
          </>
        )}
        {mode === 'ingredients' && (
          <Button size="small" onClick={() => setManual(!manual)} disabled={busy || !!pending}>
            {manual ? 'Freitext eintragen' : 'Manuell eintragen'}
          </Button>
        )}
        <Button variant="outlined" size="small" onClick={() => setSuggestOpen(true)} disabled={busy || !!pending}>
          Mahlzeiten vorschlagen
        </Button>
      </Stack>
      {fiberAsk && (
        <FiberDialog ingredient={fiberAsk.ingredient} onDone={fiberDone} onSkip={() => fiberDone(null)} />
      )}
      {speculation && (
        <SpeculateDialog date={date} items={speculation} onEnter={enterSpeculation} onClose={() => setSpeculation(null)} />
      )}
      <MealSuggestDialog open={suggestOpen} date={date} onClose={() => setSuggestOpen(false)} onSaved={onSaved} />
      {plate && (
        <PlateReviewDialog
          key={plate.estimateId}
          estimate={plate}
          initialHint={plateHint}
          onReestimate={reestimatePlate}
          known={plateKnown}
          busy={busy}
          onConfirm={confirmPlate}
          onClose={() => setPlate(null)}
        />
      )}
      {current && !scanning && (
        <IngredientPickerDialog
          key={current.name}
          ingredientName={current.name}
          kind={pending?.kind === 'dish' ? 'dish' : 'ingredient'}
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
        <Alert severity="success" variant="filled" onClose={() => setSavedInfo(null)} sx={{ width: "100%", whiteSpace: "pre-line" }}>
          {savedInfo}
        </Alert>
      </Snackbar>
    </Box>
  );
}
