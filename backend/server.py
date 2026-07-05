from http.server import BaseHTTPRequestHandler, HTTPServer
import json
import sqlite3
from pathlib import Path
from urllib.parse import urlparse
import subprocess
import platform


ROOT = Path(__file__).resolve().parent
DB_PATH = ROOT / "bakery.db"

undo = []

def connect():
    connection = sqlite3.connect(DB_PATH)
    connection.row_factory = sqlite3.Row
    return connection


def init_db():
    with connect() as db:
        db.executescript(
            """
            CREATE TABLE IF NOT EXISTS ingredients (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              name TEXT NOT NULL UNIQUE,
              unit TEXT NOT NULL,
              quantity REAL NOT NULL DEFAULT 0,
              total_cost REAL NOT NULL DEFAULT 0,
              purchased_cost REAL NOT NULL DEFAULT 0,
              reorder_level REAL NOT NULL DEFAULT 0,
              created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            );

            CREATE TABLE IF NOT EXISTS fixed_costs (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              name TEXT NOT NULL,
              amount REAL NOT NULL,
              period TEXT NOT NULL DEFAULT 'monthly',
              created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            );

            CREATE TABLE IF NOT EXISTS orders (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              customer TEXT NOT NULL,
              item TEXT NOT NULL,
              quantity REAL NOT NULL,
              unit_price REAL NOT NULL,
              total REAL NOT NULL,
              created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            );

            CREATE TABLE IF NOT EXISTS pending_orders (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              customer TEXT NOT NULL,
              item TEXT NOT NULL,
              quantity REAL NOT NULL,
              unit_price REAL NOT NULL,
              total REAL NOT NULL,
              due_date TEXT,
              notes TEXT,
              created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            );

            CREATE TABLE IF NOT EXISTS recipes (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              name TEXT NOT NULL UNIQUE,
              yield_count REAL NOT NULL DEFAULT 1,
              created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            );

            CREATE TABLE IF NOT EXISTS recipe_items (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              recipe_id INTEGER NOT NULL,
              ingredient_id INTEGER NOT NULL,
              quantity REAL NOT NULL,
              unit REAL NOT NULL,
              FOREIGN KEY (recipe_id) REFERENCES recipes(id) ON DELETE CASCADE,
              FOREIGN KEY (ingredient_id) REFERENCES ingredients(id)
            );

            """
        )
        columns = [row["name"] for row in db.execute("PRAGMA table_info(ingredients)").fetchall()]
        if "purchased_cost" not in columns:
            db.execute("ALTER TABLE ingredients ADD COLUMN purchased_cost REAL NOT NULL DEFAULT 0")
            db.execute("UPDATE ingredients SET purchased_cost = total_cost WHERE purchased_cost = 0")



def rows(cursor):
    return [dict(row) for row in cursor.fetchall()]


def dashboard():
    with connect() as db:
        ingredients = rows(
            db.execute(
                """
                SELECT *,
                  CASE WHEN quantity > 0 THEN total_cost / quantity ELSE 0 END AS unit_cost
                FROM ingredients
                ORDER BY name
                """
            )
        )
        fixed_costs = rows(db.execute("SELECT * FROM fixed_costs ORDER BY created_at DESC"))
        recipes = rows(db.execute("SELECT * FROM recipes ORDER BY name"))
        orders = rows(db.execute("SELECT * FROM orders ORDER BY created_at DESC, id DESC"))
        pending_orders = rows(db.execute("SELECT * FROM pending_orders ORDER BY due_date IS NULL, due_date, created_at DESC"))
        recipe_rows = rows(
            db.execute(
                """
                SELECT recipe_items.*, ingredients.name AS ingredient_name, ingredients.unit
                FROM recipe_items
                JOIN ingredients ON ingredients.id = recipe_items.ingredient_id
                ORDER BY recipe_items.id
                """
            )
        )


    recipe_items = {}
    for item in recipe_rows:
        recipe_items.setdefault(str(item["recipe_id"]), []).append(item)

    revenue = sum(order["total"] for order in orders)
    fixed_total = sum(item["amount"] for item in fixed_costs)
    variable_total = sum(item["purchased_cost"] for item in ingredients)
    total_costs = fixed_total + variable_total

    return {
        "ingredients": ingredients,
        "fixed_costs": fixed_costs,
        "recipes": recipes,
        "recipe_items": recipe_items,
        "orders": orders,
        "pending_orders": pending_orders,
        "finance": {
            "revenue": revenue,
            "fixed_costs": fixed_total,
            "variable_costs": variable_total,
            "total_costs": total_costs,
            "profit": revenue - total_costs,
        },
    }


def require_fields(payload, fields):
    missing = [field for field in fields if payload.get(field) in (None, "")]
    if missing:
        raise ValueError(f"Missing required field: {', '.join(missing)}")


class Handler(BaseHTTPRequestHandler):

    def _send(self, status, payload):
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS")
        self.end_headers()
        self.wfile.write(json.dumps(payload).encode("utf-8"))


    def _payload(self):
        length = int(self.headers.get("Content-Length", 0))
        if not length:
            return {}
        return json.loads(self.rfile.read(length).decode("utf-8"))

    def do_OPTIONS(self):
        self._send(204, {})

    def do_GET(self):
        path = urlparse(self.path).path
        if path == "/api/dashboard":
            self._send(200, dashboard())
            return
        self._send(404, {"error": "Not found"})

    def do_POST(self):
        path = urlparse(self.path).path
        try:
            payload = self._payload()
            if path == "/api/ingredients":
                result = self.add_ingredient(payload)
            elif path == "/api/fixed-costs":
                result = self.add_fixed_cost(payload)
            elif path == "/api/orders":
                result = self.add_order(payload)
            elif path == "/api/pending-orders":
                result = self.add_pending_order(payload)
            elif path == "/api/pending-orders/complete":
                result = self.complete_pending_order(payload)
            elif path == "/api/recipes":
                result = self.add_recipe(payload)
            elif path == "/api/recipes/produce":
                result = self.produce_recipe(payload)
            elif path == "/api/inventory/deduct":
                result = self.deduct_inventory(payload)
            else:
                self._send(404, {"error": "Not found"})
                return
            self._send(200, result)
        except ValueError as exc:
            self._send(400, {"error": str(exc)})
        except sqlite3.IntegrityError as exc:
            self._send(400, {"error": f"Database constraint failed: {exc}"})
        except Exception as exc:
            self._send(500, {"error": str(exc)})

    def do_DELETE(self):
        path = urlparse(self.path).path
        try:
            parts = path.strip("/").split("/")
            if len(parts) == 3 and parts[:2] == ["api", "orders"]:
                result = self.delete_order(int(parts[2]))
            elif len(parts) == 3 and parts[:2] == ["api", "ingredients"]:
                result = self.delete_inventory(int(parts[2]))
            elif len(parts) == 3 and parts[:2] == ["api", "fixed-costs"]:
                result = self.delete_fixed_inv(int(parts[2]))
            elif len(parts) == 4 and parts[:3] == ["api", "ingredients","undo"]:
                result = self.undo_inventory(int(parts[3]))
            else:
                self._send(404, {"error": "Not found"})
                return
            self._send(200, result)
        except ValueError as exc:
            self._send(400, {"error": str(exc)})
        except Exception as exc:
            self._send(500, {"error": str(exc)})

    def add_ingredient(self, payload):
        require_fields(payload, ["name", "unit", "quantity", "total_cost"])
        quantity = float(payload["quantity"])
        total_cost = float(payload["total_cost"])
        unit = str(payload['unit'])
        min_quantity = float(payload['reorder_level'])
        if unit == 'kg':
            quantity = quantity*1000
            min_quantity = min_quantity*1000
            unit = 'g'
        elif unit == 'l' or unit == 'L':
            quantity = quantity*1000
            min_quantity = min_quantity*1000
            unit = 'ml'
        if quantity <= 0 or total_cost < 0:
            raise ValueError("Quantity must be positive and cost cannot be negative.")

        with connect() as db:
            existing = db.execute(
                "SELECT id, quantity, total_cost FROM ingredients WHERE lower(name) = lower(?)",
                (payload["name"].strip().capitalize(),),
            ).fetchone()
            if existing:
                db.execute(
                    """
                    UPDATE ingredients
                    SET quantity = quantity + ?,
                        total_cost = total_cost + ?,
                        purchased_cost = purchased_cost + ?,
                        unit = ?,
                    WHERE id = ?
                    """,
                    (
                        quantity,
                        total_cost,
                        total_cost,
                        unit,
                        existing["id"],
                    ),
                )
                ingredient_id = existing["id"]
                
            else:
                cursor = db.execute(
                    """
                    INSERT INTO ingredients (name, unit, quantity, total_cost, purchased_cost, reorder_level)
                    VALUES (?, ?, ?, ?, ?, ?)
                    """,
                    (
                        payload["name"].strip().capitalize(),
                        unit,
                        quantity,
                        total_cost,
                        total_cost,
                        min_quantity,
                    ),
                )
                ingredient_id = cursor.lastrowid
        undo.append({'id': ingredient_id,'quantity':quantity,'cost': total_cost, 'min_quantity': min_quantity })
        return {"id": ingredient_id}

    def add_fixed_cost(self, payload):
        require_fields(payload, ["name", "amount", "period"])
        amount = float(payload["amount"])
        if amount < 0:
            raise ValueError("Amount cannot be negative.")
        with connect() as db:
            cursor = db.execute(
                "INSERT INTO fixed_costs (name, amount, period) VALUES (?, ?, ?)",
                (payload["name"].strip().capitalize(), amount, payload["period"]),
            )
        return {"id": cursor.lastrowid}

    def add_order(self, payload):
        require_fields(payload, ["customer", "item", "quantity", "unit_price"])
        quantity = float(payload["quantity"])
        unit_price = float(payload["unit_price"])
        if quantity <= 0 or unit_price < 0:
            raise ValueError("Quantity must be positive and price cannot be negative.")
        with connect() as db:
            cursor = insert_order(db, payload["customer"], payload["item"], quantity, unit_price)
        return {"id": cursor.lastrowid}

    def delete_order(self, order_id):
        with connect() as db:
            cursor = db.execute("DELETE FROM orders WHERE id = ?", (order_id,))
            if cursor.rowcount == 0:
                raise ValueError("Order not found.")
        return {"ok": True}

    def add_pending_order(self, payload):
        require_fields(payload, ["customer", "item", "quantity", "unit_price"])
        quantity = float(payload["quantity"])
        unit_price = float(payload["unit_price"])
        if quantity <= 0 or unit_price < 0:
            raise ValueError("Quantity must be positive and price cannot be negative.")
        with connect() as db:
            cursor = db.execute(
                """
                INSERT INTO pending_orders (customer, item, quantity, unit_price, total, due_date, notes)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    payload["customer"],
                    payload["item"],
                    quantity,
                    unit_price,
                    quantity * unit_price,
                    payload.get("due_date") or None,
                    payload.get("notes") or None,
                ),
            )
        return {"id": cursor.lastrowid}

    def complete_pending_order(self, payload):
        require_fields(payload, ["id"])
        pending_id = int(payload["id"])
        with connect() as db:
            pending = db.execute("SELECT * FROM pending_orders WHERE id = ?", (pending_id,)).fetchone()
            if not pending:
                raise ValueError("Pending order not found.")
            cursor = insert_order(
                db,
                pending["customer"],
                pending["item"],
                pending["quantity"],
                pending["unit_price"],
            )
            db.execute("DELETE FROM pending_orders WHERE id = ?", (pending_id,))
        return {"id": cursor.lastrowid}

    def add_recipe(self, payload):
        require_fields(payload, ["name", "yield_count", "ingredients"])
        ingredients = payload.get("ingredients") or []
        if not ingredients:
            raise ValueError("Add at least one ingredient to the recipe.")
        with connect() as db:
            cursor = db.execute(
                "INSERT INTO recipes (name, yield_count) VALUES (?, ?)",
                (payload["name"].strip().capitalize(), float(payload["yield_count"])),
            )
            recipe_id = cursor.lastrowid
            for item in ingredients:
                unit = item["unit"]
                quantity = float(item["quantity"])
                if unit == 'kg':
                    quantity = quantity*1000
                    unit = 'g'
                elif unit == 'l' or unit == 'L':
                    quantity = quantity*1000
                    unit = 'ml'
                db.execute(
                    "INSERT INTO recipe_items (recipe_id, ingredient_id, quantity, unit) VALUES (?, ?, ?, ?)",
                    (recipe_id, int(item["ingredient_id"]), quantity, unit),
                )
        return {"id": recipe_id}

    def deduct_inventory(self, payload):
        require_fields(payload, ["ingredient_id", "quantity","unit"])
        ingredient_id = int(payload["ingredient_id"])
        quantity = float(payload["quantity"])
        unit = str(payload["unit"])
        if unit == 'kg':
            quantity = quantity*1000
            unit = 'g'
        elif unit == 'l' or unit == 'L':
            quantity = quantity*1000
            unit = 'ml'
        if quantity <= 0:
            raise ValueError("Quantity must be positive.")
        deduct_items([(ingredient_id, quantity)])
        return {"ok": True}
    
    def undo_inventory(self, ingredient_id):
        try:
            last_change = undo[len(undo)-1]
        except:
            raise IndexError("Cannot undo")
        with connect() as db:
            values = db.execute("SELECT quantity, total_cost, purchased_cost FROM ingredients WHERE id = ?",(last_change['id'],),).fetchone()
            if last_change['quantity']>values['quantity'] or last_change['cost']>values['total_cost'] or last_change['cost']>values['purchased_cost'] or last_change['id']!=ingredient_id:
                raise ValueError("Cannot undo")
            undo.pop()
            db.execute("""
                    UPDATE ingredients
                    SET quantity = quantity - ?,
                        total_cost = total_cost - ?,
                        purchased_cost = purchased_cost - ?,
                        reorder_level = ?
                    WHERE id = ?
                    """,
                    (
                        last_change['quantity'],
                        last_change['cost'],
                        last_change['cost'],
                        last_change['min_quantity'],
                        last_change['id'],
                    ),
                )
        return {"ok": True}
    
    def delete_inventory(self,ingredient_id):
        with connect() as db:
            cursor = db.execute("DELETE FROM ingredients WHERE id = ?", (ingredient_id,))
            if cursor.rowcount == 0:
                raise ValueError("Fixed costs not found.")
        return {"ok": True}   
    
    def delete_fixed_inv(self,ingredient_id):
        with connect() as db:
            cursor = db.execute("DELETE FROM fixed_costs WHERE id = ?", (ingredient_id,))
            if cursor.rowcount == 0:
                raise ValueError("Fixed costs not found.")
        return {"ok": True}   


    def produce_recipe(self, payload):
        require_fields(payload, ["recipe_id", "batches"])
        recipe_id = int(payload["recipe_id"])
        batches = float(payload["batches"])
        if batches <= 0:
            raise ValueError("Batches must be positive.")
        with connect() as db:
            recipe_items = rows(
                db.execute(
                    "SELECT ingredient_id, quantity FROM recipe_items WHERE recipe_id = ?",
                    (recipe_id,),
                )
            )
        if not recipe_items:
            raise ValueError("Recipe has no ingredients.")
        deduct_items([(item["ingredient_id"], item["quantity"] * batches) for item in recipe_items])
        return {"ok": True}


def deduct_items(items):
    with connect() as db:
        for ingredient_id, quantity in items:
            current = db.execute(
                "SELECT name, quantity, total_cost FROM ingredients WHERE id = ?",
                (ingredient_id,),
            ).fetchone()
            if not current:
                raise ValueError("Ingredient not found.")
            if current["quantity"] < quantity:
                raise ValueError(f"Not enough {current['name']} in inventory.")

        for ingredient_id, quantity in items:
            current = db.execute(
                "SELECT quantity, total_cost FROM ingredients WHERE id = ?",
                (ingredient_id,),
            ).fetchone()
            unit_cost = current["total_cost"] / current["quantity"] if current["quantity"] else 0
            db.execute(
                """
                UPDATE ingredients
                SET quantity = quantity - ?,
                    total_cost = max(total_cost - ?, 0)
                WHERE id = ?
                """,
                (quantity, unit_cost * quantity, ingredient_id),
            )


def insert_order(db, customer, item, quantity, unit_price):
    return db.execute(
        """
        INSERT INTO orders (customer, item, quantity, unit_price, total)
        VALUES (?, ?, ?, ?, ?)
        """,
        (customer, item, quantity, unit_price, quantity * unit_price),
    )


def kill_vite_processes():
    if platform.system() == "Windows":
        subprocess.run(['taskkill', '/F', '/IM', 'node.exe'])
    else:
        subprocess.run(['pkill', '-f', 'vite'])


def start_vite_server():
    global vite_process
    directory = Path(__file__).resolve()
    directory = directory.parent.parent
    print(str(directory))
    subprocess.Popen(['npm','run','dev'],shell=True,cwd=directory)

def main():
    init_db()
    server = HTTPServer(("127.0.0.1", 8000), Handler)
    start_vite_server()
    print("Bakery API running at http://127.0.0.1:8000")
    server.serve_forever()


if __name__ == "__main__":
    main()


