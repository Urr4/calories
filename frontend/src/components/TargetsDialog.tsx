import { useEffect, useState } from 'react';
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Button,
  TextField,
  Stack,
  Alert,
} from '@mui/material';
import { errorMessage, targetsApi } from '../api/client';
import type { Targets } from '../types';

interface Props {
  open: boolean;
  targets: Targets;
  onClose: () => void;
  onSaved: (targets: Targets) => void;
}

const FIELDS: { key: keyof Targets; label: string }[] = [
  { key: 'calories', label: 'Kalorien (kcal)' },
  { key: 'saltG', label: 'Salz (g)' },
  { key: 'fatG', label: 'Fett (g)' },
  { key: 'proteinG', label: 'Eiweiß (g)' },
  { key: 'carbsG', label: 'Kohlenhydrate (g)' },
];

export default function TargetsDialog({ open, targets, onClose, onSaved }: Props) {
  const [values, setValues] = useState<Record<keyof Targets, string>>(toStrings(targets));
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setValues(toStrings(targets));
      setError(null);
    }
  }, [open, targets]);

  const parsed = Object.fromEntries(
    FIELDS.map(({ key }) => [key, Number(values[key].replace(',', '.'))])
  ) as unknown as Targets;
  const valid = FIELDS.every(({ key }) => parsed[key] > 0);

  const save = async () => {
    try {
      onSaved(await targetsApi.save(parsed));
      onClose();
    } catch (err) {
      setError(errorMessage(err, 'Speichern fehlgeschlagen.'));
    }
  };

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle>Tägliche Soll-Mengen</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ mt: 1 }}>
          {error && <Alert severity="error">{error}</Alert>}
          {FIELDS.map(({ key, label }) => (
            <TextField
              key={key}
              label={label}
              value={values[key]}
              onChange={(e) => setValues({ ...values, [key]: e.target.value })}
              slotProps={{ htmlInput: { inputMode: 'decimal' } }}
              fullWidth
            />
          ))}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Abbrechen</Button>
        <Button variant="contained" onClick={save} disabled={!valid}>
          Speichern
        </Button>
      </DialogActions>
    </Dialog>
  );
}

function toStrings(t: Targets): Record<keyof Targets, string> {
  return {
    calories: String(t.calories),
    saltG: String(t.saltG),
    fatG: String(t.fatG),
    proteinG: String(t.proteinG),
    carbsG: String(t.carbsG),
  };
}
