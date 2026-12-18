import { useState } from 'react';
import { Alert, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, Stack, TextField, Typography } from '@mui/material';
import { errorMessage, ingredientsApi } from '../api/client';
import type { Ingredient } from '../types';

interface Props {
  ingredient: Ingredient;
  onDone: (ingredient: Ingredient) => void;
  onSkip: () => void;
}

// Asks for the fibre value of an ingredient that has none yet (enter or estimate online).
export default function FiberDialog({ ingredient, onDone, onSkip }: Props) {
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const num = Number(value.replace(',', '.'));
  const valid = value.trim() !== '' && Number.isFinite(num) && num >= 0 && num <= 100;

  const estimate = async () => {
    setBusy(true);
    setError(null);
    try {
      const { fiberPer100g } = await ingredientsApi.estimateFiber(ingredient.id);
      if (fiberPer100g == null) setError('Es konnte kein Wert geschätzt werden.');
      else setValue(String(fiberPer100g).replace('.', ','));
    } catch (err) {
      setError(errorMessage(err, 'Schätzung fehlgeschlagen.'));
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      onDone(await ingredientsApi.setFiber(ingredient.id, num));
    } catch (err) {
      setError(errorMessage(err, 'Speichern fehlgeschlagen.'));
      setBusy(false);
    }
  };

  return (
    <Dialog open fullWidth maxWidth="xs" onClose={onSkip}>
      <DialogTitle>Ballaststoffe für „{ingredient.name}“</DialogTitle>
      <DialogContent>
        <Stack spacing={1.5} sx={{ mt: 0.5 }}>
          <Typography variant="body2" color="text.secondary">
            Für diese Zutat ist noch kein Ballaststoffwert gespeichert (g je 100 g).
          </Typography>
          {error && <Alert severity="error">{error}</Alert>}
          <TextField
            size="small"
            label="Ballaststoffe (g je 100 g)"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            slotProps={{ htmlInput: { inputMode: 'decimal' } }}
            disabled={busy}
          />
          <Button onClick={estimate} disabled={busy} startIcon={busy ? <CircularProgress size={16} /> : undefined}>
            Online schätzen
          </Button>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onSkip} disabled={busy}>Überspringen</Button>
        <Button variant="contained" onClick={save} disabled={busy || !valid}>Speichern</Button>
      </DialogActions>
    </Dialog>
  );
}
