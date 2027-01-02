/** What a client tells its model of the server as a whole: the order to use the tools in. */
export const INSTRUCTIONS = `Kumiki is a declarative language for web apps. A program is a .kumiki file, or a directory whose name ends in .kumiki.

1. Before you write Kumiki, read the skill "author" with kumiki_skills_get. kumiki_spec_search finds what it leaves open, and kumiki_spec_get reads it.
2. Write one definition at a time: kumiki_add, which also begins a new program, and kumiki_replace, or kumiki_patch_apply for definitions that have to change together. kumiki_list, kumiki_view and kumiki_refs read a program without its whole text, and kumiki_revert undoes an edit.
3. Verify what you wrote: kumiki_check finds errors, kumiki_smoke runs the app and uses it, and kumiki_run_scenario shows that it does what was asked for. A program that passes kumiki_check can still fail when it runs.
4. On a diagnostic, kumiki_explain explains its code, and kumiki_fix repairs the ones that have a repair.`;
