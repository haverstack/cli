---
'@haverstack/cli': minor
---

Show an enum field's allowed values in scaffolded records, `edit --all` and `types show`. Before
writing, refuse a value outside an enum's list, non-finite numbers, non-JSON values and over-deep
nesting, inside open containers too, naming the field.
