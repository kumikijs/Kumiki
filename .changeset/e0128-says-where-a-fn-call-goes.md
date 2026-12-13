---
"@kumikijs/compiler": patch
---

E0128 now says where to call a `fn` that computes a value written as a container's child: where the value is used, as in `Card(f())`, since the call written as the child is E0128 itself.
