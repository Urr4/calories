import { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  List,
  ListItemButton,
  ListItemText,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { errorMessage, ingredientsApi } from '../api/client';
import type { Ingredient } from '../types';

const FIELDS = [
  ['caloriesPer100g', 'kcal'],
  ['proteinPer100g', 'Eiweiß (g)'],
  ['fatPer100g', 'Fett (g)'],
  ['carbsPer100g', 'Kohlenhydrate (g)'],
  ['saltPer100g', 'Salz (g)'],
] as const;

type Field = (typeof FIELDS)[number][0];

const SOURCE_LABEL: Record<Ingredient['source'], string> = {
  openfoodfacts: 'Open Food Facts',
  usda: 'USDA',
  web: 'Online',
  manual: 'manuell',
};

function EditDialog({ ingredient, onClose, onChanged }: {
  ingredient: Ingredient;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [name, setName] = useState(ingredient.name);
  const [values, setValues] = useState<Record<Field, string>>(
    Object.fromEntries(FIELDS.map(([k]) => [k, String(ingredient[k])])) as Record<Field, string>
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const nums = Object.fromEntries(
    FIELDS.map(([k]) => [k, Number(values[k].replace(',', '.'))])
  ) as Record<Field, number>;
  const valid = name.trim() !== '' && FIELDS.every(([k]) => values[k].trim() !== '' && nums[k] >= 0);

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      onChanged();
    } catch (err) {
      setError(errorMessage(err, 'Aktion fehlgeschlagen.'));
      setBusy(false);
    }
  };

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle>Zutat bearbeiten</DialogTitle>
      <DialogContent>
        <Stack spacing={1.5} sx={{ pt: 1 }}>
          {error && <Alert severity="error">{error}</Alert>}
          <Typography variant="caption" color="text.secondary">
            Quelle: {SOURCE_LABEL[ingredient.source]}. Bereits gespeicherte Mahlzeiten behalten ihre
            Werte, Änderungen gelten für neue Einträge.
          </Typography>
          <TextField size="small" label="Name" value={name} onChange={(e) => setName(e.target.value)} />
          <Typography variant="body2" color="text.secondary">Werte je 100 g:</Typography>
          {FIELDS.map(([k, label]) => (
            <TextField
              key={k}
              size="small"
              label={label}
              value={values[k]}
              onChange={(e) => setValues({ ...values, [k]: e.target.value })}
              slotProps={{ htmlInput: { inputMode: 'decimal' } }}
            />
          ))}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button
          color="error"
          disabled={busy}
          onClick={() => window.confirm(`„${ingredient.name}“ löschen?`) && run(() => ingredientsApi.remove(ingredient.id))}
          sx={{ mr: 'auto' }}
        >
          Löschen
        </Button>
        <Button onClick={onClose}>Abbrechen</Button>
        <Button
          variant="contained"
          disabled={busy || !valid}
          onClick={() => run(() => ingredientsApi.update(ingredient.id, { name: name.trim(), ...nums }))}
        >
          Speichern
        </Button>
      </DialogActions>
    </Dialog>
  );
}

// Lists the stored ingredients (searchable) so wrong values can be corrected.
export default function IngredientsPage() {
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<Ingredient[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Ingredient | null>(null);

  const load = useCallback(async () => {
    try {
      setItems(await ingredientsApi.list(query));
      setError(null);
    } catch (err) {
      setError(errorMessage(err, 'Zutaten konnten nicht geladen werden.'));
    }
  }, [query]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <Box sx={{ p: 2 }}>
      <Stack spacing={1.5}>
        {error && <Alert severity="error">{error}</Alert>}
        <TextField size="small" label="Zutat suchen" value={query} onChange={(e) => setQuery(e.target.value)} />
        {items.length === 0 && <Typography color="text.secondary">Keine Zutaten gefunden.</Typography>}
        <List dense disablePadding>
          {items.map((i) => (
            <ListItemButton key={i.id} onClick={() => setEditing(i)}>
              <ListItemText
                primary={i.name}
                secondary={`${i.caloriesPer100g} kcal · ${i.proteinPer100g} g Eiweiß · ${i.fatPer100g} g Fett · ${i.carbsPer100g} g KH · ${i.saltPer100g} g Salz je 100 g · ${SOURCE_LABEL[i.source]}`}
              />
            </ListItemButton>
          ))}
        </List>
      </Stack>
      {editing && (
        <EditDialog
          key={editing.id}
          ingredient={editing}
          onClose={() => setEditing(null)}
          onChanged={() => {
            setEditing(null);
            load();
          }}
        />
      )}
    </Box>
  );
}
