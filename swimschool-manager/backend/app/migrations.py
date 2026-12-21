from app.db import get_connection


def ensure_schema_and_seed() -> None:
    """Apply incremental, non-destructive migrations for client portal accounts."""
    with get_connection() as conn:
        with conn.cursor() as cur:
            # Dodanie opcjonalnego powiazania klienta z kontem logowania w users
            cur.execute(
                """
                ALTER TABLE clients
                ADD COLUMN IF NOT EXISTS user_id uuid;
                """
            )
            cur.execute(
                """
                DO $$
                BEGIN
                    IF NOT EXISTS (
                        SELECT 1 FROM pg_constraint WHERE conname = 'clients_user_id_fkey'
                    ) THEN
                        ALTER TABLE clients
                        ADD CONSTRAINT clients_user_id_fkey
                        FOREIGN KEY (user_id) REFERENCES users(id)
                        ON DELETE SET NULL DEFERRABLE INITIALLY IMMEDIATE;
                    END IF;
                END $$;
                """
            )
            cur.execute(
                """
                CREATE UNIQUE INDEX IF NOT EXISTS uq_clients_user_id
                ON clients (user_id)
                WHERE user_id IS NOT NULL;
                """
            )

            # Konta testowe dla klientow (bez naruszania istniejacych rekordow)
            cur.execute(
                """
                INSERT INTO users (id, email, password_hash, first_name, last_name, phone)
                VALUES
                    ('00000000-0000-0000-0000-000000000021', 'klient1@1.test', 'demo_hash_klient1', 'Tomasz', 'Nowak', '500300301'),
                    ('00000000-0000-0000-0000-000000000023', 'klient3@1.test', 'demo_hash_klient3', 'Kamil', 'Wiśniewski', '500300302')
                ON CONFLICT (email) DO NOTHING;
                """
            )

            # Powiazanie istniejacych kursantow z odpowiadajacymi im kontami w users po emailu (jesli user_id jest puste)
            cur.execute(
                """
                UPDATE clients c
                SET user_id = u.id
                FROM users u
                LEFT JOIN staff_members sm ON sm.id = u.id
                LEFT JOIN instructors i ON i.id = u.id
                WHERE c.user_id IS NULL
                  AND c.email IS NOT NULL
                  AND LOWER(c.email) = LOWER(u.email)
                  AND sm.id IS NULL
                  AND i.id IS NULL;
                """
            )

            # Kontrola wplat za karnety (niedestrukcyjna migracja tabeli passes)
            cur.execute(
                """
                ALTER TABLE passes
                ADD COLUMN IF NOT EXISTS price_amount numeric(10, 2) NOT NULL DEFAULT 0,
                ADD COLUMN IF NOT EXISTS paid_amount numeric(10, 2) NOT NULL DEFAULT 0,
                ADD COLUMN IF NOT EXISTS payment_method varchar(30),
                ADD COLUMN IF NOT EXISTS paid_at timestamp,
                ADD COLUMN IF NOT EXISTS payment_notes text;
                """
            )
        conn.commit()
