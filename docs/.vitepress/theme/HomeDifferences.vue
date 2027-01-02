<script setup lang="ts">
import { computed } from "vue";

const props = withDefaults(defineProps<{ lang?: "en" | "ja" }>(), { lang: "en" });

/** One thing the rule needs; `code` is what the author writes for it, absent where nothing is. */
type Need = { what: string; kumiki?: string; react: string };
type Step = { title: string; note: string; is?: "gate" | "skipped" };
type Part = { name: string; note?: string; edited?: boolean };

const needs = {
  check: { kumiki: "Int where between(13, 120)", react: "n < 13 || n > 120" },
  whole: { react: "!/^-?\\d+$/.test(age)" },
  message: { react: '"Must be between 13 and 120"' },
  submit: { react: "if (Object.values(errors).some(…)) return;" },
  show: { kumiki: "error(field=form.age)", react: "{errors.age && <p>{errors.age}</p>}" },
};

const definitions = [
  "slot form",
  "slot welcome",
  "reducer submit",
  "tile SignupForm",
  "tile App",
  "app SignupDemo",
];

const TEXT = {
  en: {
    auto: "automatic",
    edited: "edit",
    rule: {
      title: "A rule is written once, in the type",
      lead: "What you write to make age a whole number from 13 to 120",
      need: "Needed for it",
      count: "Places to write",
      needs: [
        { what: "Check the range", ...needs.check },
        { what: "Check for a whole number", ...needs.whole },
        { what: "Write the error message", ...needs.message },
        { what: "Hold an invalid submit back", ...needs.submit },
        { what: "Show the message", ...needs.show },
      ] as Need[],
    },
    data: {
      title: "A reducer receives only valid data",
      lead: "When someone types 200 as the age and submits",
      kumiki: [
        { title: "200", note: "Typed into the field" },
        { title: "The type checks it", note: "Out of range, so it stops here", is: "gate" },
        { title: "reducer submit", note: "Does not run", is: "skipped" },
      ] as Step[],
      react: [
        { title: "200", note: "Typed into the field" },
        { title: "submit(e)", note: "age is still a string, and unchecked" },
        { title: "The if you wrote", note: "Forget it, and 200 goes through", is: "gate" },
      ] as Step[],
    },
    edit: {
      title: "An edit stays within one definition",
      lead: "When the upper limit of age becomes 150",
      kumiki: "1 edit. Every other definition stays as it is.",
      react: "2 edits. The condition and the message have to agree.",
      parts: [
        { name: "validate", note: "condition", edited: true },
        { name: "validate", note: "message", edited: true },
        { name: "App", note: "state" },
        { name: "App", note: "submit" },
        { name: "App", note: "JSX" },
      ] as Part[],
    },
  },
  ja: {
    auto: "自動",
    edited: "変更",
    rule: {
      title: "ルールは型に 1 回だけ書く",
      lead: "年齢を 13〜120 の整数に限るために書くもの",
      need: "必要なもの",
      count: "書く場所",
      needs: [
        { what: "範囲の判定", ...needs.check },
        { what: "整数かどうかの判定", ...needs.whole },
        { what: "エラーメッセージ", ...needs.message },
        { what: "不正な送信の差し止め", ...needs.submit },
        { what: "メッセージの表示", ...needs.show },
      ] as Need[],
    },
    data: {
      title: "reducer には正しいデータしか届かない",
      lead: "年齢に 200 と入力して送信したとき",
      kumiki: [
        { title: "200", note: "入力欄に入力する" },
        { title: "型が検査する", note: "範囲外なのでここで止まる", is: "gate" },
        { title: "reducer submit", note: "実行されない", is: "skipped" },
      ] as Step[],
      react: [
        { title: "200", note: "入力欄に入力する" },
        { title: "submit(e)", note: "age は未検査の文字列のまま" },
        { title: "自分で書いた if", note: "書き忘れると 200 が通る", is: "gate" },
      ] as Step[],
    },
    edit: {
      title: "変更が 1 つの定義で終わる",
      lead: "年齢の上限を 150 に変えるとき",
      kumiki: "変更は 1 か所。ほかの定義はそのまま。",
      react: "変更は 2 か所。判定とメッセージを揃える。",
      parts: [
        { name: "validate", note: "判定", edited: true },
        { name: "validate", note: "メッセージ", edited: true },
        { name: "App", note: "状態" },
        { name: "App", note: "submit" },
        { name: "App", note: "JSX" },
      ] as Part[],
    },
  },
} as const;
const t = computed(() => TEXT[props.lang]);

const written = (side: "kumiki" | "react") =>
  t.value.rule.needs.filter((need) => need[side] !== undefined).length;
const lanes = computed(() => [
  {
    name: "Kumiki",
    steps: t.value.data.kumiki,
    parts: [{ name: "type Signup", edited: true }, ...definitions.map((name) => ({ name }))] as Part[],
    edit: t.value.edit.kumiki,
  },
  {
    name: "React",
    steps: t.value.data.react,
    parts: t.value.edit.parts,
    edit: t.value.edit.react,
  },
]);
</script>

<template>
  <div class="hd">
    <section class="hd-card hd-wide">
      <h3 class="hd-title">{{ t.rule.title }}</h3>
      <p class="hd-lead">{{ t.rule.lead }}</p>
      <table class="hd-table">
        <thead>
          <tr>
            <th scope="col">{{ t.rule.need }}</th>
            <th scope="col">Kumiki</th>
            <th scope="col">React</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="need in t.rule.needs" :key="need.what">
            <th scope="row">{{ need.what }}</th>
            <td>
              <code v-if="need.kumiki">{{ need.kumiki }}</code>
              <span v-else class="hd-auto">{{ t.auto }}</span>
            </td>
            <td><code>{{ need.react }}</code></td>
          </tr>
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">{{ t.rule.count }}</th>
            <td class="hd-count hd-brand">{{ written("kumiki") }}</td>
            <td class="hd-count">{{ written("react") }}</td>
          </tr>
        </tfoot>
      </table>
    </section>

    <section class="hd-card">
      <h3 class="hd-title">{{ t.data.title }}</h3>
      <p class="hd-lead">{{ t.data.lead }}</p>
      <div class="hd-lanes">
        <div v-for="lane in lanes" :key="lane.name">
          <p class="hd-lane">{{ lane.name }}</p>
          <ol class="hd-flow">
            <li v-for="step in lane.steps" :key="step.title" :class="step.is && `hd-${step.is}`">
              <strong>{{ step.title }}</strong>
              <span>{{ step.note }}</span>
            </li>
          </ol>
        </div>
      </div>
    </section>

    <section class="hd-card">
      <h3 class="hd-title">{{ t.edit.title }}</h3>
      <p class="hd-lead">{{ t.edit.lead }}</p>
      <div class="hd-lanes">
        <div v-for="lane in lanes" :key="lane.name">
          <p class="hd-lane">{{ lane.name }}</p>
          <ul class="hd-parts">
            <li
              v-for="part in lane.parts"
              :key="`${part.name} ${part.note}`"
              :class="{ 'hd-edited': part.edited }"
            >
              <span
                ><code>{{ part.name }}</code
                ><template v-if="part.note">{{ part.note }}</template></span
              >
              <b v-if="part.edited">{{ t.edited }}</b>
            </li>
          </ul>
          <p class="hd-result">{{ lane.edit }}</p>
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
.hd {
  display: grid;
  gap: 16px;
  margin: 24px 0;
}
@media (min-width: 960px) {
  .hd {
    grid-template-columns: 1fr 1fr;
  }
  .hd-wide {
    grid-column: 1 / -1;
  }
}
.hd-card {
  min-width: 0;
  padding: 24px;
  border: 1px solid var(--vp-c-divider);
  border-radius: 12px;
  background: var(--vp-c-bg-soft);
}
.hd .hd-title {
  margin: 0;
  font-size: 18px;
  line-height: 1.5;
}
.hd .hd-lead {
  margin: 4px 0 16px;
  font-size: 14px;
  color: var(--vp-c-text-2);
}
.hd .hd-table {
  display: table;
  width: 100%;
  margin: 0;
  border-collapse: collapse;
}
.hd .hd-table tr {
  border: 0;
  border-top: 1px solid var(--vp-c-divider);
  background: none;
}
.hd .hd-table thead tr {
  border-top: 0;
}
.hd .hd-table th,
.hd .hd-table td {
  padding: 10px 16px 10px 0;
  border: 0;
  background: none;
  font-size: 14px;
  text-align: left;
  color: var(--vp-c-text-1);
}
.hd .hd-table thead th,
.hd .hd-table tbody th {
  font-weight: 500;
  color: var(--vp-c-text-2);
}
.hd .hd-table code {
  white-space: nowrap;
}
.hd .hd-table .hd-count {
  font-size: 24px;
  font-weight: 600;
  line-height: 1.2;
}
.hd .hd-table .hd-brand {
  color: var(--vp-c-brand-1);
}
@media (max-width: 959px) {
  .hd .hd-table tr {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 4px 16px;
    padding: 10px 0;
  }
  .hd .hd-table th,
  .hd .hd-table td {
    padding: 0;
  }
  .hd .hd-table th[scope="row"] {
    grid-column: 1 / -1;
  }
  .hd .hd-table thead th:first-child {
    display: none;
  }
  .hd .hd-table code {
    white-space: normal;
    overflow-wrap: anywhere;
  }
}
.hd-auto {
  padding: 2px 10px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 600;
  color: var(--vp-c-brand-1);
  background: var(--vp-c-brand-soft);
}
.hd-lanes {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
}
.hd .hd-lane {
  margin: 0 0 8px;
  font-size: 13px;
  font-weight: 600;
  color: var(--vp-c-text-2);
}
.hd .hd-flow,
.hd .hd-parts {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  margin: 0;
  padding: 0;
  list-style: none;
}
.hd .hd-flow {
  gap: 24px;
}
.hd .hd-parts {
  gap: 6px;
}
.hd-flow li,
.hd-parts li {
  margin: 0;
  border: 1px solid var(--vp-c-divider);
  border-radius: 8px;
  background: var(--vp-c-bg);
}
.hd-flow li {
  position: relative;
  display: grid;
  padding: 8px 12px;
  font-size: 14px;
  line-height: 1.5;
}
.hd-flow li span {
  font-size: 12px;
  color: var(--vp-c-text-2);
}
.hd-flow li + li::before {
  content: "↓" / "";
  position: absolute;
  top: -23px;
  left: 50%;
  line-height: 20px;
  color: var(--vp-c-text-3);
}
.hd-flow .hd-gate {
  border-color: var(--vp-c-brand-1);
}
.hd-flow .hd-skipped {
  border-style: dashed;
  background: none;
  color: var(--vp-c-text-2);
}
.hd-flow .hd-skipped::before {
  content: "×" / "";
}
.hd-parts li {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  padding: 4px 8px;
  font-size: 12px;
  color: var(--vp-c-text-2);
}
.hd-parts span {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0 6px;
  min-width: 0;
}
.hd-parts code {
  padding: 0;
  background: none;
  color: var(--vp-c-text-1);
}
.hd-parts .hd-edited {
  border-color: var(--vp-c-brand-1);
  background: var(--vp-c-brand-soft);
}
.hd-parts b {
  flex: none;
  font-weight: 600;
  color: var(--vp-c-brand-1);
}
.hd .hd-result {
  margin: 12px 0 0;
  font-size: 13px;
  line-height: 1.6;
}
</style>
