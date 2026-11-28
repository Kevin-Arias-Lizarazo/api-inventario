-- Case-insensitive name checks (Java contarPorNombre) filter with lower(nombre) = lower(?), which
-- cannot use the plain *_nombre_idx indexes: every check was a full table scan, so a CSV import of
-- n rows cost O(n^2) while blocking the event loop (C19).
-- Expression indexes on exactly that expression. They are NOT unique: existing data may already
-- hold names that differ only in case, and uniqueness stays a use-case rule, as in Java.
-- catalogos-prestaciones compares upper(nombre) on two small catalogs and is not imported: no index.

CREATE INDEX IF NOT EXISTS herramientas_nombre_lower_idx ON herramientas (lower(nombre));
CREATE INDEX IF NOT EXISTS materiales_nombre_lower_idx ON materiales (lower(nombre));
CREATE INDEX IF NOT EXISTS consumibles_nombre_lower_idx ON consumibles (lower(nombre));
CREATE INDEX IF NOT EXISTS epp_nombre_lower_idx ON epp (lower(nombre));
CREATE INDEX IF NOT EXISTS empleados_nombre_lower_idx ON empleados (lower(nombre));
CREATE INDEX IF NOT EXISTS proyectos_nombre_lower_idx ON proyectos (lower(nombre));
CREATE INDEX IF NOT EXISTS categorias_gasto_nombre_lower_idx ON categorias_gasto (lower(nombre));
