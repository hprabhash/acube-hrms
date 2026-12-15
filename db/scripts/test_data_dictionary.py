"""Tests for data_dictionary.py. Run: python -m unittest discover -s db/scripts -p "test_*.py"."""
import json
import os
import tempfile
import unittest
from unittest import mock

import data_dictionary as dd


def table(name, **kw):
    return {"name": name, "comment": kw.get("comment"), "rls": kw.get("rls", True), "force_rls": kw.get("force", False)}


def sample():
    return {
        "version": 40,
        "tables": [table("employees", comment="People.\nOne per employment."), table("tenants", rls=False)],
        "columns": [
            {"table": "employees", "name": "id", "type": "uuid", "not_null": True, "default": "uuidv7()", "comment": None},
            {"table": "employees", "name": "gender", "type": "text", "not_null": False, "default": None,
             "comment": "Optional;\nfemale, male or other"},
            {"table": "tenants", "name": "id", "type": "uuid", "not_null": True, "default": None, "comment": None},
        ],
        "constraints": [
            {"table": "employees", "kind": "p", "name": "employees_pkey", "definition": "PRIMARY KEY (id)"},
            {"table": "employees", "kind": "c", "name": "employees_gender_check",
             "definition": "CHECK ((gender = ANY (ARRAY['female'::text,\n 'male'::text, 'other'::text])))"},
            {"table": "employees", "kind": "f", "name": "employees_tenant_fk",
             "definition": "FOREIGN KEY (tenant_id) REFERENCES tenants(id)"},
        ],
        "indexes": [{"table": "employees", "name": "employees_code", "definition": "btree (tenant_id, employee_code)"}],
        "policies": [
            {"table": "employees", "name": "tenant_isolation", "mode": "RESTRICTIVE", "command": "ALL",
             "roles": "acube_app", "using": "(tenant_id = app.current_tenant())", "with_check": None},
            {"table": "employees", "name": "records_view", "mode": "PERMISSIVE", "command": "SELECT",
             "roles": "acube_app", "using": "app.has_permission('a|b')", "with_check": None},
        ],
        "triggers": [{"table": "employees", "name": "employees_touch",
                      "definition": "BEFORE UPDATE ON public.employees FOR EACH ROW EXECUTE FUNCTION app.touch()"}],
        "grants": [{"table": "employees", "grantee": "acube_app", "privileges": "SELECT"}],
        "functions": [
            {"name": "app_set_employee_gender", "args": "p_employee_id uuid, p_gender text", "returns": "timestamp with time zone",
             "definer": True, "comment": None, "execute": "acube_app"},
            {"name": "touch", "args": "", "returns": "trigger", "definer": False, "comment": "Sets updated_at.", "execute": None},
        ],
    }


GROUPS = [("People", "employees"), ("Platform", "tenants")]
CLASSES = {"employees": "Personal", "tenants": "Internal"}


class BuildTest(unittest.TestCase):
    def build(self, data=None):
        with mock.patch.object(dd, "GROUPS", GROUPS), mock.patch.object(dd, "DATA_CLASS", CLASSES):
            return dd.build(data or sample())

    def test_multi_line_values_stay_on_one_line(self):
        text = self.build()
        check = [l for l in text.splitlines() if "employees_gender_check" in l]
        self.assertEqual(len(check), 1)
        self.assertIn("ARRAY['female'::text, 'male'::text, 'other'::text]", check[0])
        self.assertIn("People. One per employment.", text)
        self.assertIn("| `gender` | `text` | yes |  | Optional; female, male or other |", text)

    def test_every_table_part_is_present(self):
        text = self.build()
        self.assertIn("- **Schema version:** migration 00040", text)
        self.assertIn("- **Row-level security:** yes", text)
        self.assertIn("- **Row-level security:** no (platform or pre-tenant table)", text)
        self.assertIn("- **Grants:** `acube_app` SELECT", text)
        self.assertIn("- Primary key `employees_pkey`: `PRIMARY KEY (id)`", text)
        self.assertIn("- Foreign key `employees_tenant_fk`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`", text)
        self.assertIn("- Index `employees_code`: `btree (tenant_id, employee_code)`", text)
        self.assertIn("- `tenant_isolation` (restrictive, ALL, to acube_app); using `(tenant_id = app.current_tenant())`", text)
        self.assertIn("app.has_permission('a\\|b')", text, "pipes in expressions are escaped for tables")
        self.assertIn("- `employees_touch`: `BEFORE UPDATE ON public.employees", text)

    def test_functions_show_security_and_execute_grants(self):
        text = self.build()
        self.assertIn("| `app_set_employee_gender(p_employee_id uuid, p_gender text)` | `timestamp with time zone` | definer | acube_app |", text)
        self.assertIn("| `touch()` | `trigger` | invoker | owner only | Sets updated_at. |", text)

    def test_groups_follow_their_order(self):
        text = self.build()
        self.assertLess(text.index("## People"), text.index("## Platform"))
        self.assertLess(text.index("## Platform"), text.index("## Functions of schema `app`"))

    def test_a_table_missing_from_groups_fails(self):
        data = sample()
        data["tables"].append(table("payroll_runs"))
        with self.assertRaises(SystemExit) as e:
            self.build(data)
        self.assertIn("tables missing from GROUPS: payroll_runs", str(e.exception))

    def test_a_grouped_table_not_in_the_database_fails(self):
        data = sample()
        data["tables"] = [t for t in data["tables"] if t["name"] != "tenants"]
        with self.assertRaises(SystemExit) as e:
            self.build(data)
        self.assertIn("not in the database: tenants", str(e.exception))

    def test_an_unclassified_table_fails(self):
        with mock.patch.object(dd, "GROUPS", GROUPS), mock.patch.object(dd, "DATA_CLASS", {"employees": "Personal"}):
            with self.assertRaises(SystemExit) as e:
                dd.build(sample())
        self.assertIn("tables missing from DATA_CLASS: tenants", str(e.exception))

    def test_the_real_groups_and_classes_agree(self):
        grouped = [t for _g, names in dd.GROUPS for t in names.split()]
        self.assertEqual(len(grouped), len(set(grouped)), "no table is grouped twice")
        self.assertEqual(sorted(set(grouped) - set(dd.DATA_CLASS)), [], "every grouped table has a data class")

    def test_client_contacts_make_clients_personal(self):
        # IMP-133 (Codex): a client's primary contact is an identifiable person.
        self.assertTrue(dd.DATA_CLASS["clients"].startswith("Personal"), dd.DATA_CLASS["clients"])


class LoadTest(unittest.TestCase):
    def test_reads_json_extracts_with_line_breaks_and_empty_ones(self):
        data = sample()
        with tempfile.TemporaryDirectory() as d:
            for name in dd.EXTRACTS:
                rows = data[name]
                with open(os.path.join(d, f"{name}.json"), "w", encoding="utf-8") as fh:
                    # psql prints an empty json_agg as nothing; an extract may also be pretty-printed.
                    fh.write("" if name == "triggers" else json.dumps(rows, indent=2))
            with open(os.path.join(d, "version.txt"), "w", encoding="utf-8") as fh:
                fh.write("40\n")
            loaded = dd.load(d)
        self.assertEqual(loaded["triggers"], [])
        self.assertEqual(loaded["constraints"][1]["definition"], data["constraints"][1]["definition"])
        self.assertEqual(loaded["version"], 40)


if __name__ == "__main__":
    unittest.main()
