import React, { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  Coins,
  Package,
  Plus,
  ReceiptText,
  Scale,
  ShoppingBasket,
  Sparkles,
  Trash2,
  Undo,
  Utensils,
  WalletCards,
} from 'lucide-react';
import './styles.css';

const API_BASE = 'http://127.0.0.1:8000/api';

const tabs = [
  { id: 'orders', label: 'Orders', icon: ClipboardList },
  { id: 'pending', label: 'Pending', icon: CalendarClock },
  { id: 'costs', label: 'Costs', icon: Coins },
  { id: 'inventory', label: 'Inventory', icon: Package },
  { id: 'recipes', label: 'Recipes', icon: Utensils },
];

const emptyData = {
  ingredients: [],
  fixed_costs: [],
  recipes: [],
  recipe_items: {},
  orders: [],
  pending_orders: [],
  finance: { revenue: 0, fixed_costs: 0, variable_costs: 0, total_costs: 0, profit: 0 },
};

function money(value) {
  return Number(value || 0).toLocaleString('en-IN', {
    style: 'currency',
    currency: 'INR',
  });
}

function number(value) {
  return Number(value || 0).toLocaleString(undefined, {
    maximumFractionDigits: 2,
  });
}

async function api(path, options = {}) {
  const response = await fetch(`${API_BASE}${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({ error: 'Request failed' }));
    throw new Error(error.error || 'Request failed');
  }
  return response.json();
}

function App() {
  const [activeTab, setActiveTab] = useState('orders');
  const [data, setData] = useState(emptyData);
  const [message, setMessage] = useState('Ready for the next bake.');
  const [error, setError] = useState('');

  async function loadData() {
    const next = await api('/dashboard');
    setData(next);
  }

  async function run(action, successMessage) {
    setError('');
    try {
      await action();
      await loadData();
      setMessage(successMessage);
    } catch (err) {
      setError(err.message);
    }
  }

  useEffect(() => {
    loadData().catch((err) => setError(err.message));
  }, []);

  const financeCards = useMemo(
    () => [
      { label: 'Revenue', value: money(data.finance.revenue), tone: 'green' },
      { label: 'Fixed costs', value: money(data.finance.fixed_costs), tone: 'amber' },
      { label: 'Variable costs', value: money(data.finance.variable_costs), tone: 'amber' },
      { label: 'Profit', value: money(data.finance.profit), tone: data.finance.profit >= 0 ? 'green' : 'red' },
    ],
    [data.finance]
  );

  return (
    <main className="shell">
      <header className="app-header">
        <div>
          <p className="eyebrow">Home bakery operations</p>
          <h1>Kitchen inventory manager</h1>
        </div>
        <div className="status-pill">
          <Sparkles size={18} />
          <span>{error || message}</span>
        </div>
      </header>

      <nav className="tabs" aria-label="Bakery sections">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          return (
            <button
              className={activeTab === tab.id ? 'tab active' : 'tab'}
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              type="button"
            >
              <Icon size={18} />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>

      {error ? <div className="error-banner">{error}</div> : null}

      {activeTab === 'orders' && (
        <OrdersTab data={data} financeCards={financeCards} run={run} />
      )}
      {activeTab === 'pending' && <PendingOrdersTab data={data} run={run} />}
      {activeTab === 'costs' && <CostsTab data={data} run={run} />}
      {activeTab === 'inventory' && <InventoryTab data={data} run={run} />}
      {activeTab === 'recipes' && <RecipesTab data={data} run={run} />}
    </main>
  );
}

function FormCard({ title, icon: Icon, children }) {
  return (
    <section className="panel">
      <div className="panel-title">
        <Icon size={20} />
        <h2>{title}</h2>
      </div>
      {children}
    </section>
  );
}

function OrdersTab({ data, financeCards, run }) {
  const [form, setForm] = useState({ customer: '', item: '', quantity: 1, price: '' });

  function submit(event) {
    event.preventDefault();
    run(
      () =>
        api('/orders', {
          method: 'POST',
          body: JSON.stringify({
            customer: form.customer,
            item: form.item,
            quantity: Number(form.quantity),
            unit_price: Number(form.price),
          }),
        }),
      'Order added and revenue updated.'
    );
    setForm({ customer: '', item: '', quantity: 1, price: '' });
  }

  function deleteOrder(order) {
    run(
      () => api(`/orders/${order.id}`, { method: 'DELETE' }),
      'Order deleted and revenue updated.'
    );
  }

  return (
    <div className="content-grid two">
      <FormCard title="Order management" icon={ReceiptText}>
        <form className="form-grid" onSubmit={submit}>
          <label>
            Customer
            <input required value={form.customer} onChange={(e) => setForm({ ...form, customer: e.target.value })} />
          </label>
          <label>
            Order item
            <input required value={form.item} onChange={(e) => setForm({ ...form, item: e.target.value })} />
          </label>
          <label>
            Quantity
            <input min="1" required type="number" value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })} />
          </label>
          <label>
            Price each
            <input min="0" required step="0.01" type="number" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} />
          </label>
          <button className="primary" type="submit">
            <Plus size={18} />
            Add order
          </button>
        </form>
      </FormCard>

      <section className="panel finance-panel">
        <div className="panel-title">
          <WalletCards size={20} />
          <h2>Financial snapshot</h2>
        </div>
        <div className="metric-grid">
          {financeCards.map((card) => (
            <div className={`metric ${card.tone}`} key={card.label}>
              <span>{card.label}</span>
              <strong>{card.value}</strong>
            </div>
          ))}
        </div>
      </section>

      <section className="panel wide">
        <div className="panel-title">
          <ClipboardList size={20} />
          <h2>Recent orders</h2>
        </div>
        <DataTable
          columns={['Customer', 'Item', 'Qty', 'Price each', 'Total', 'Actions']}
          rows={data.orders.map((order) => [
            order.customer,
            order.item,
            number(order.quantity),
            money(order.unit_price),
            money(order.total),
            <button className="icon-action danger" onClick={() => deleteOrder(order)} title="Delete order" type="button">
              <Trash2 size={16} />
              Delete
            </button>,
          ])}
          empty="No orders yet."
        />
      </section>
    </div>
  );
}

function PendingOrdersTab({ data, run }) {
  const [form, setForm] = useState({
    customer: '',
    item: '',
    quantity: 1,
    price: '',
    due_date: '',
    notes: '',
  });

  function submit(event) {
    event.preventDefault();
    run(
      () =>
        api('/pending-orders', {
          method: 'POST',
          body: JSON.stringify({
            customer: form.customer,
            item: form.item,
            quantity: Number(form.quantity),
            unit_price: Number(form.price),
            due_date: form.due_date,
            notes: ' ',
          }),
        }),
      'Pending order added.'
    );
    setForm({ customer: '', item: '', quantity: 1, price: '', due_date: '', notes: '' });
  }

  function completeOrder(order) {
    run(
      () =>
        api('/pending-orders/complete', {
          method: 'POST',
          body: JSON.stringify({ id: order.id }),
        }),
      'Pending order completed and revenue updated.'
    );
  }

  return (
    <div className="content-grid two">
      <FormCard title="Add pending order" icon={CalendarClock}>
        <form className="form-grid" onSubmit={submit}>
          <label>
            Customer
            <input required value={form.customer} onChange={(e) => setForm({ ...form, customer: e.target.value })} />
          </label>
          <label>
            Order item
            <input required value={form.item} onChange={(e) => setForm({ ...form, item: e.target.value })} />
          </label>
          <label>
            Quantity
            <input min="1" required type="number" value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })} />
          </label>
          <label>
            Price each
            <input min="0" required step="0.01" type="number" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} />
          </label>
          <label>
            Due date
            <input type="date" value={form.due_date} onChange={(e) => setForm({ ...form, due_date: e.target.value })} />
          </label>
          <button className="primary" type="submit">
            <Plus size={18} />
            Add pending order
          </button>
        </form>
      </FormCard>

      <section className="panel">
        <div className="panel-title">
          <CheckCircle2 size={20} />
          <h2>Pending summary</h2>
        </div>
        <div className="metric-grid single">
          <div className="metric amber">
            <span>Pending revenue</span>
            <strong>{money(data.pending_orders.reduce((sum, order) => sum + order.total, 0))}</strong>
          </div>
          <div className="metric green">
            <span>Pending orders</span>
            <strong>{number(data.pending_orders.length)}</strong>
          </div>
        </div>
      </section>

      <section className="panel wide">
        <div className="panel-title">
          <CalendarClock size={20} />
          <h2>Pending orders</h2>
        </div>
        <DataTable
          columns={['Customer', 'Item', 'Qty', 'Price each', 'Total', 'Due', 'Actions']}
          rows={data.pending_orders.map((order) => [
            order.customer,
            order.item,
            number(order.quantity),
            money(order.unit_price),
            money(order.total),
            order.due_date || 'No date',
            <button className="icon-action success" onClick={() => completeOrder(order)} title="Mark completed" type="button">
              <CheckCircle2 size={16} />
              Complete
            </button>,
          ])}
          empty="No pending orders yet."
        />
      </section>
    </div>
  );
}

function CostsTab({ data, run }) {
  const [ingredient, setIngredient] = useState({ name: '', unit: 'g', quantity: '', cost: '', reorder: '' });
  const [fixed, setFixed] = useState({ name: '', amount: '', period: 'monthly' });

  function addIngredient(event) {
    event.preventDefault();
    run(
      () =>
        api('/ingredients', {
          method: 'POST',
          body: JSON.stringify({
            name: ingredient.name,
            unit: ingredient.unit,
            quantity: Number(ingredient.quantity),
            total_cost: Number(ingredient.cost),
            reorder_level: Number(ingredient.reorder || 0),
          }),
        }),
      'Variable cost added and inventory updated.'
    );
    setIngredient({ name: '', unit: 'g', quantity: '', cost: '', reorder: '' });
  }

  function deleteInventory(item) {
    run(() => api(`/ingredients/${item.id}`,{ method : 'DELETE' }),
      'Inventory item deleted and the costs are updated.'
    );
  }

  function undoInventory(item) {
    run(() => api(`/ingredients/undo/${item.id}`,{ method: 'DELETE'}),
      'Most recent change has been undone'
    );
  }

  function deleteFixedCosts(item) {
    run(() => api(`/fixed-costs/${item.id}`,{ method : 'DELETE' }),
      'Fixed cost item deleted and the costs are updated.'
    );
  }

  function addFixed(event) {
    event.preventDefault();
    run(
      () =>
        api('/fixed-costs', {
          method: 'POST',
          body: JSON.stringify({ name: fixed.name, amount: Number(fixed.amount), period: 'one-time'}),
        }),
      'Fixed cost recorded.'
    );
    setFixed({ name: '', amount: '', period: 'monthly' });
  }

  return (
    <div className="content-grid two">
      <FormCard title="Variable costs and ingredients" icon={ShoppingBasket}>
        <form className="form-grid" onSubmit={addIngredient}>
          <label>
            Item
            <input placeholder="Butter" required value={ingredient.name} onChange={(e) => setIngredient({ ...ingredient, name: e.target.value })} />
          </label>
          <label>
            Unit
            <select required value={ingredient.unit} onChange={(e) => setIngredient({...ingredient,unit: e.target.value})}>
                  <option value="">Unit</option>
                  <option key='kg' value='kg'>kg</option>
                  <option key='g' value='g'>g</option>
                  <option key='ml' value='ml'>ml</option>
                  <option key='L' value='L'>L</option>
            </select>
          </label>
          <label>
            Quantity purchased
            <input min="0" required step="0.01" type="number" value={ingredient.quantity} onChange={(e) => setIngredient({ ...ingredient, quantity: e.target.value })} />
          </label>
          <label>
            Total cost
            <input min="0" required step="0.01" type="number" value={ingredient.cost} onChange={(e) => setIngredient({ ...ingredient, cost: e.target.value })} />
          </label>
          <label>
            Min Quantity
            <input min="0" step="0.01" type="number" value={ingredient.reorder} onChange={(e) => setIngredient({ ...ingredient, reorder: e.target.value })} />
          </label>
          <button className="primary" type="submit">
            <Plus size={18} />
            Add ingredient
          </button>
        </form>
      </FormCard>

      <FormCard title="Fixed costs" icon={Coins}>
        <form className="form-grid" onSubmit={addFixed}>
          <label>
            Cost name
            <input placeholder="Fridge" required value={fixed.name} onChange={(e) => setFixed({ ...fixed, name: e.target.value })} />
          </label>
          <label>
            Amount
            <input min="0" required step="0.01" type="number" value={fixed.amount} onChange={(e) => setFixed({ ...fixed, amount: e.target.value })} />
          </label>
          <button className="primary" type="submit">
            <Plus size={18} />
            Add fixed cost
          </button>
        </form>
      </FormCard>

      <section className="panel wide">
        <div className="panel-title">
          <Scale size={20} />
          <h2>Recorded costs</h2>
        </div>
        <div className="split-list">
          <DataTable
            columns={['Ingredient', 'Stock', 'Inventory value', 'Purchased cost','Actions']}
            rows={data.ingredients.map((item) => [
              item.name,
              `${number(item.quantity)} ${item.unit}`,
              money(item.total_cost),
              money(item.purchased_cost),
            <div className='two-buttons'>
            <button className="icon-action danger" onClick={() => undoInventory(item)} title="Undo changes" type="button">
              <Undo size={16} />
            </button>
            <button className="icon-action danger" onClick={() => deleteInventory(item)} title="Delete item" type="button">
              <Trash2 size={16} /> 
            </button>
            </div>,])}
            empty="No ingredient costs yet."
          />
          <hr className="divider" />
          <DataTable
            columns={['Fixed cost', 'Amount', 'Period','Actions']}
            rows={data.fixed_costs.map((item) => [
              item.name, 
              money(item.amount), 
              item.period,
            <button className="icon-action danger" onClick={() => deleteFixedCosts(item)} title="Delete item" type="button">
              <Trash2 size={16} />
              Delete
            </button>,])}
            empty="No fixed costs yet."
          />
        </div>
      </section>
    </div>
  );
}

function InventoryTab({ data, run }) {
  const [deduct, setDeduct] = useState({ ingredient_id: '', quantity: '' , unit: ''});

  function submit(event) {
    event.preventDefault();
    run(
      () =>
        api('/inventory/deduct', {
          method: 'POST',
          body: JSON.stringify({
            ingredient_id: Number(deduct.ingredient_id),
            quantity: Number(deduct.quantity),
            unit: String(deduct.unit)
          }),
        }),
      'Inventory deducted directly.'
    );
    setDeduct({ ingredient_id: '', quantity: '', unit: '' });
  }

  return (
    <div className="content-grid two_imbalenced">
      <section className="panel">
        <div className="panel-title">
          <Package size={20} />
          <h2>Ingredient inventory</h2>
        </div>
        <div className="inventory-grid">
          {data.ingredients.map((item) => (
            <article className={item.quantity <= item.reorder_level ? 'inventory-card low' : 'inventory-card'} key={item.id}>
              <div>
                <h3>{item.name}</h3>
                <p>{number(item.quantity)} {item.unit}</p>
              </div>
              <span>{item.quantity <= item.reorder_level ? 'Low stock' : money(item.unit_cost)}</span>
            </article>
          ))}
          {!data.ingredients.length ? <p className="empty">Add ingredient costs to populate inventory.</p> : null}
        </div>
      </section>

      <FormCard title="Deduct directly" icon={Trash2}>
        <form className="form-grid" onSubmit={submit}>
          <label>
            Ingredient
            <select required value={deduct.ingredient_id} onChange={(e) => setDeduct({ ...deduct, ingredient_id: e.target.value })}>
              <option value="">Select an item</option>
              {data.ingredients.map((item) => (
                <option key={item.id} value={item.id}>{item.name}</option>
              ))}
            </select>
          </label>
          <label>
            Quantity to deduct
            <input min="0.01" required step="0.01" type="number" value={deduct.quantity} onChange={(e) => setDeduct({ ...deduct, quantity: e.target.value })} />
          </label>
          <label>
            Unit
            <select required value={deduct.unit} onChange={(e) => setDeduct({...deduct,unit: e.target.value})}>
                  <option value="">Unit</option>
                  <option key='kg' value='kg'>kg</option>
                  <option key='g' value='g'>g</option>
                  <option key='ml' value='ml'>ml</option>
                  <option key='L' value='L'>L</option>
            </select>
          </label>
          <button className="primary" type="submit">
            <Trash2 size={18} />
            Deduct inventory
          </button>
        </form>
      </FormCard>
    </div>
  );
}

function RecipesTab({ data, run }) {
  const [recipe, setRecipe] = useState({ name: '', yield_count: 1 });
  const [items, setItems] = useState([{ ingredient_id: '', quantity: '' ,unit: ''}]);
  const [produce, setProduce] = useState({ recipe_id: '', batches: 1 });

  function addRow() {
    setItems([...items, { ingredient_id: '', quantity: '' , unit: ''}]);
  }

  function updateRow(index, patch) {
    setItems(items.map((item, current) => (index === current ? { ...item, ...patch } : item)));
  }

  function saveRecipe(event) {
    event.preventDefault();
    run(
      () =>
        api('/recipes', {
          method: 'POST',
          body: JSON.stringify({
            name: recipe.name,
            yield_count: Number(recipe.yield_count),
            ingredients: items.map((item) => ({
              ingredient_id: Number(item.ingredient_id),
              quantity: Number(item.quantity),
              unit: String(item.unit),
            })),
          }),
        }),
      'Recipe saved for future deduction.'
    );
    setRecipe({ name: '', yield_count: 1 });
    setItems([{ ingredient_id: '', quantity: '' ,unit: ''}]);
  }

  function produceRecipe(event) {
    event.preventDefault();
    run(
      () =>
        api('/recipes/produce', {
          method: 'POST',
          body: JSON.stringify({ recipe_id: Number(produce.recipe_id), batches: Number(produce.batches) }),
        }),
      'Recipe produced and ingredients deducted.'
    );
    setProduce({ recipe_id: '', batches: 1 });
  }

  return (
    <div className="content-grid two">
      <FormCard title="Add recipe" icon={Utensils}>
        <form className="form-grid" onSubmit={saveRecipe}>
          <label>
            Recipe name
            <input required value={recipe.name} onChange={(e) => setRecipe({ ...recipe, name: e.target.value })} />
          </label>
          <label>
            Yield
            <input min="1" required type="number" value={recipe.yield_count} onChange={(e) => setRecipe({ ...recipe, yield_count: e.target.value })} />
          </label>
          <div className="ingredient-lines">
            {items.map((item, index) => (
              <div className="line" key={`${index}-${item.ingredient_id}`}>
                <select required value={item.ingredient_id} onChange={(e) => updateRow(index, { ingredient_id: e.target.value })}>
                  <option value="">Ingredient</option>
                  {data.ingredients.map((ingredient) => (
                    <option key={ingredient.id} value={ingredient.id}>{ingredient.name}</option>
                  ))}
                </select>
                <input min="0.01" placeholder="Qty" required step="0.01" type="number" value={item.quantity} onChange={(e) => updateRow(index, { quantity: e.target.value })} />
                <select required value={item.unit} onChange={(e) => updateRow(index,{unit: e.target.value})}>
                  <option value="">Unit</option>
                  <option key='kg' value='kg'>kg</option>
                  <option key='g' value='g'>g</option>
                  <option key='ml' value='ml'>ml</option>
                  <option key='L' value='L'>L</option>
                </select>  
              </div>
            ))}
          </div>
          <button className="secondary" onClick={addRow} type="button">
            <Plus size={18} />
            Ingredient
          </button>
          <button className="primary" type="submit">
            <Plus size={18} />
            Save recipe
          </button>
        </form>
      </FormCard>

      <FormCard title="Use existing recipe" icon={ReceiptText}>
        <form className="form-grid" onSubmit={produceRecipe}>
          <label>
            Recipe
            <select required value={produce.recipe_id} onChange={(e) => setProduce({ ...produce, recipe_id: e.target.value })}>
              <option value="">Select a recipe</option>
              {data.recipes.map((item) => (
                <option key={item.id} value={item.id}>{item.name}</option>
              ))}
            </select>
          </label>
          <label>
            Batches
            <input min="1" required type="number" value={produce.batches} onChange={(e) => setProduce({ ...produce, batches: e.target.value })} />
          </label>
          <button className="primary" type="submit">
            <Trash2 size={18} />
            Deduct recipe ingredients
          </button>
        </form>
      </FormCard>

      <section className="panel wide">
        <div className="panel-title">
          <Utensils size={20} />
          <h2>Recipe book</h2>
        </div>
        <div className="recipe-grid">
          {data.recipes.map((recipeItem) => (
            <article className="recipe-card" key={recipeItem.id}>
              <h3>{recipeItem.name}</h3>
              <p>Yield: {number(recipeItem.yield_count)}</p>
              <ul>
                {(data.recipe_items[recipeItem.id] || []).map((item) => (
                  <li key={item.id}>{item.ingredient_name}: {number(item.quantity)} {item.unit}</li>
                ))}
              </ul>
            </article>
          ))}
          {!data.recipes.length ? <p className="empty">No recipes saved yet.</p> : null}
        </div>
      </section>
    </div>
  );
}

function DataTable({ columns, rows, empty }) {
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>{columns.map((column) => <th key={column}>{column}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={index}>
              {row.map((cell, cellIndex) => <td key={`${index}-${cellIndex}`}>{cell}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
      {!rows.length ? <p className="empty">{empty}</p> : null}
    </div>
  );
}

createRoot(document.getElementById('root')).render(<App />);
