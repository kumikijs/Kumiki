<script setup lang="ts">
import { computed } from "vue";
import { type Measure, difference, figure } from "./comparison.ts";

type Group = { title: string; rows: Measure[] };

const { lang = "en", groups } = defineProps<{ lang?: "en" | "ja"; groups: Group[] }>();

const words = {
  en: {
    measure: "Measure",
    result: "Result",
    even: "about the same",
    less: (who: string, ratio: string) => `${who}: ${ratio}× less`,
  },
  ja: {
    measure: "項目",
    result: "結果",
    even: "ほぼ同じ",
    less: (who: string, ratio: string) => `${who} が ${ratio} 倍少ない`,
  },
};
const text = computed(() => words[lang]);

const sides = [
  { key: "kumiki", name: "Kumiki" },
  { key: "react", name: "React" },
] as const;

const width = (row: Measure, side: "kumiki" | "react") =>
  `${(row[side] / Math.max(row.kumiki, row.react)) * 100}%`;

const result = (row: Measure) => {
  const { better, ratio } = difference(row);
  if (better === null) return text.value.even;
  return text.value.less(better === "kumiki" ? "Kumiki" : "React", ratio.toFixed(1));
};
</script>

<template>
  <div class="ct">
    <table>
      <thead>
        <tr>
          <th scope="col">{{ text.measure }}</th>
          <th v-for="side in sides" :key="side.key" scope="col">{{ side.name }}</th>
          <th scope="col">{{ text.result }}</th>
        </tr>
      </thead>
      <tbody v-for="group in groups" :key="group.title">
        <tr class="ct-group">
          <th colspan="4" scope="colgroup">{{ group.title }}</th>
        </tr>
        <tr v-for="row in group.rows" :key="row.label">
          <th scope="row">{{ row.label }}</th>
          <td v-for="side in sides" :key="side.key" class="ct-side">
            <span class="ct-value">{{ figure(row[side.key], row.unit) }}</span>
            <span class="ct-track" aria-hidden="true"
              ><span
                class="ct-fill"
                :class="`ct-${side.key}`"
                :style="{ width: width(row, side.key) }"
              ></span
            ></span>
          </td>
          <td :class="['ct-result', `ct-better-${difference(row).better ?? 'none'}`]">
            {{ result(row) }}
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

<style scoped>
.ct {
  margin: 24px 0;
}
.ct table {
  display: table;
  width: 100%;
  margin: 0;
  border-collapse: collapse;
  font-size: 14px;
  line-height: 1.5;
}
.ct tr,
.ct th,
.ct td {
  border: 0;
  background: none;
}
.ct tbody tr {
  border-top: 1px solid var(--vp-c-divider);
}
.ct th,
.ct td {
  padding: 8px 12px;
  text-align: left;
  vertical-align: middle;
}
.ct thead th {
  color: var(--vp-c-text-2);
  font-weight: 500;
}
.ct tbody th {
  color: var(--vp-c-text-1);
  font-weight: 400;
}
.ct .ct-group th {
  padding-top: 20px;
  font-weight: 600;
}
.ct-side {
  width: 18%;
}
.ct-value {
  display: block;
  font-variant-numeric: tabular-nums;
}
.ct-track {
  display: block;
  margin-top: 4px;
}
.ct-fill {
  display: block;
  height: 6px;
  border-radius: 0 3px 3px 0;
}
.ct-kumiki {
  background: var(--vp-c-brand-1);
}
.ct-react {
  background: var(--vp-c-gray-1);
}
.ct-result {
  color: var(--vp-c-text-2);
  white-space: nowrap;
}
.ct-better-kumiki {
  color: var(--vp-c-brand-1);
  font-weight: 600;
}
.ct-better-react {
  color: var(--vp-c-text-1);
  font-weight: 600;
}

@media (max-width: 640px) {
  .ct table {
    font-size: 13px;
  }
  .ct th,
  .ct td {
    padding-inline: 0 12px;
  }
  .ct td:last-child {
    padding-right: 0;
  }
  .ct-side {
    width: 19%;
  }
  .ct-result {
    width: 27%;
    white-space: normal;
  }
}
</style>
