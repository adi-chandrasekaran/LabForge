# Auth And RBAC

The local launcher uses account sign-in with password hashes and server-side sessions. Each member has a separate identity on the same server. Hosted Supabase mode remains unimplemented.

Current auth backends:

- `local`: implemented for local accounts and lab chat on a single server. The first account is created on the server computer.
- `mock`: retained for isolated tests and development fixtures.
- `supabase`: declared as a placeholder and intentionally returns `501 Not Implemented` if selected before hosted auth is built.

Planned roles:

- `professor`
- `post_doc`
- `phd`
- `student`
- `intern`

Workflow library publishing is limited to professor, post_doc, and phd roles. Students and interns can create private workflows and experiments, but cannot publish to the shared library.
