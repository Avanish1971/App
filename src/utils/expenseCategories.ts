import type { ExpenseClaim } from '../types';

// Field work ke kharche ke type (mobile app aur admin dono me wahi naam)
export const EXPENSE_CATEGORIES: { id: ExpenseClaim['category']; label: string; hint: string }[] = [
  { id: 'FUEL', label: 'Petrol / Fuel', hint: 'Petrol bharwane ki photo ya bill' },
  { id: 'TRAVEL', label: 'Travel', hint: 'Bus / Train / Cab / Auto ka ticket ya bill' },
  { id: 'FOOD', label: 'Khana', hint: 'Khane ka bill' },
  { id: 'ACCOMMODATION', label: 'Hotel / Rahna', hint: 'Hotel ya lodge ki receipt' },
  { id: 'CLIENT_MEET', label: 'Client Meeting', hint: 'Meeting ke kharche ka bill' },
  { id: 'TOLL_PARKING', label: 'Toll / Parking', hint: 'Toll ya parking ki parchi' },
  { id: 'OTHER', label: 'Doosra', hint: 'Kharche ka bill ya photo' },
];

export const expenseLabel = (id: string) => EXPENSE_CATEGORIES.find((c) => c.id === id)?.label || id;
