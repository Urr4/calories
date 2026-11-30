import { useState } from 'react';
import { Alert, Box, Button, CircularProgress, Stack, TextField } from '@mui/material';
import { errorMessage, ingredientsApi, mealsApi } from '../api/client';
import type { Ingredient, Meal, ParsedItem } from '../types';
import BarcodeScanDialog from './BarcodeScanDialog';
import IngredientPickerDialog from './IngredientPickerDialog';

interface Pending {
  text: string;
  items: ParsedItem[];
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
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);

  const reset = () => {
    setPending(null);
    setScanError(null);
    setScanning(false);
  };

  // Saves the meal if every ingredient is resolved; otherwise waits for scans.
  const proceed = async (p: Pending) => {
    if (p.items.some((i) => !i.ingredient)) {
      setPending(p);
      return;
    }
    setBusy(true);
    try {
      const meal = await mealsApi.create({
        date,
        text: p.text,
        items: p.items.map((i) => ({ ingredientId: (i.ingredient as Ingredient).id, quantityG: i.quantityG })),
      });
      setText('');
      reset();
      onSaved(meal);
    } catch (err) {
      reset();
      setError(errorMessage(err, 'Mahlzeit konnte nicht gespeichert werden.'));
    } finally {
      setBusy(false);
    }
  };

  const submit = async () => {
    if (!text.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const items = await mealsApi.parse(text.trim());
      setBusy(false);
      await proceed({ text: text.trim(), items });
    } catch (err) {
      setBusy(false);
      setError(errorMessage(err, 'Analyse fehlgeschlagen.'));
    }
  };

  const unresolvedIndex = pending ? pending.items.findIndex((i) => !i.ingredient) : -1;
  const current = pending && unresolvedIndex >= 0 ? pending.items[unresolvedIndex] : null;

  // Remembers the chosen ingredient for every occurrence of this name in the meal.
  const resolved = async (ingredient: Ingredient) => {
    if (!pending || !current) return;
    const items = pending.items.map((i) =>
      i.name.toLowerCase() === current.name.toLowerCase() ? { ...i, ingredient } : i
    );
    setScanning(false);
    setScanError(null);
    await proceed({ ...pending, items });
  };

  const handleBarcode = async (barcode: string) => {
    if (!current || busy) return;
    setBusy(true);
    setScanError(null);
    try {
      const ingredient = await ingredientsApi.resolve(current.name, barcode);
      setBusy(false);
      await resolved(ingredient);
    } catch (err) {
      setBusy(false);
      setScanError(errorMessage(err, 'Barcode konnte nicht aufgelöst werden.'));
    }
  };

  return (
    <Box sx={{ p: 2 }}>
      <Stack spacing={1.5}>
        {error && <Alert severity="error" onClose={() => setError(null)}>{error}</Alert>}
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
      {current && scanning && (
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
    </Box>
  );
}
