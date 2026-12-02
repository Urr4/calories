import { useEffect, useState } from 'react';
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Button,
  TextField,
  Typography,
  Alert,
  Box,
} from '@mui/material';
import { errorMessage, targetsApi } from '../api/client';
import type { TargetAmounts, Targets } from '../types';

interface Props {
  open: boolean;
  targets: Targets;
  onClose: () => void;
  onSaved: (targets: Targets) => void;
}

const FIELDS: { key: keyof TargetAmounts; label: string }[] = [
  { key: 'calories', label: 'Kalorien (kcal)' },
  { key: 'carbsG', label: 'Kohlenhydrate (g)' },
  { key: 'fatG', label: 'Fett (g)' },
  { key: 'proteinG', label: 'Eiweiß (g)' },
  { key: 'saltG', label: 'Salz (g)' },
];

const LEVELS = [
  { key: 'min', label: 'Min' },
  { key: 'ideal', label: 'Ideal' },
  { key: 'max', label: 'Max' },
] as const;

type Form = Record<(typeof LEVELS)[number]['key'], Record<keyof TargetAmounts, string>>;

const toForm = (t: Targets): Form => {
  const conv = (a: TargetAmounts) =>
    Object.fromEntries(FIELDS.map(({ key }) => [key, String(a[key])])) as Record<keyof TargetAmounts, string>;
  return { min: conv(t.min), ideal: conv(t.ideal), max: conv(t.max) };
};

const num = (s: string) => Number(s.replace(',', '.'));

export default function TargetsDialog({ open, targets, onClose, onSaved }: Props) {
  const [values, setValues] = useState<Form>(toForm(targets));
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setValues(toForm(targets));
      setError(null);
    }
  }, [open, targets]);

  const parsed = Object.fromEntries(
    LEVELS.map(({ key: level }) => [
      level,
      Object.fromEntries(FIELDS.map(({ key }) => [key, num(values[level][key])])),
    ])
  ) as unknown as Targets;

  const rowValid = (key: keyof TargetAmounts) => {
    const { min, ideal, max } = { min: parsed.min[key], ideal: parsed.ideal[key], max: parsed.max[key] };
    return [min, ideal, max].every(Number.isFinite) && min >= 0 && ideal > 0 && min <= ideal && ideal <= max;
  };
  const valid = FIELDS.every(({ key }) => rowValid(key));

  const save = async () => {
    try {
      onSaved(await targetsApi.save(parsed));
      onClose();
    } catch (err) {
      setError(errorMessage(err, 'Speichern fehlgeschlagen.'));
    }
  };

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>Tägliche Soll-Mengen</DialogTitle>
      <DialogContent>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          Min und Max begrenzen den gewünschten Bereich, Ideal ist der Zielwert. Es muss Min ≤ Ideal ≤ Max gelten.
        </Typography>
        {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
        <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 1.5 }}>
          {LEVELS.map(({ key, label }) => (
            <Typography key={key} variant="subtitle2" sx={{ textAlign: 'center' }}>
              {label}
            </Typography>
          ))}
          {FIELDS.map(({ key: field, label: fieldLabel }) =>
            LEVELS.map(({ key: level, label }) => (
              <TextField
                key={`${field}-${level}`}
                size="small"
                label={`${label} ${fieldLabel}`}
                value={values[level][field]}
                onChange={(e) => setValues({ ...values, [level]: { ...values[level], [field]: e.target.value } })}
                error={!rowValid(field)}
                slotProps={{ htmlInput: { inputMode: 'decimal' } }}
              />
            ))
          )}
        </Box>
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
