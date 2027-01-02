<script setup lang="ts">
type Pair = { label: string; kumiki: number; react: number };

defineProps<{ rows: Pair[] }>();

const bars = ({ kumiki, react }: Pair) =>
  [
    { name: "Kumiki", value: kumiki },
    { name: "React", value: react },
  ].map((bar) => ({ ...bar, width: `${(bar.value / Math.max(kumiki, react)) * 100}%` }));
</script>

<template>
  <div class="cb">
    <figure v-for="row in rows" :key="row.label" class="cb-row">
      <figcaption>{{ row.label }}</figcaption>
      <dl>
        <div v-for="bar in bars(row)" :key="bar.name" class="cb-bar">
          <dt>{{ bar.name }}</dt>
          <dd>
            <span class="cb-track"
              ><span
                class="cb-fill"
                :class="{ 'cb-kumiki': bar.name === 'Kumiki' }"
                :style="{ width: bar.width }"
              ></span
            ></span>
            <span class="cb-value">{{ bar.value.toLocaleString("en-US") }}</span>
          </dd>
        </div>
      </dl>
    </figure>
  </div>
</template>

<style scoped>
.cb {
  display: grid;
  gap: 24px 48px;
  margin: 24px 0;
}
@media (min-width: 768px) {
  .cb {
    grid-template-columns: 1fr 1fr;
  }
}
.cb .cb-row,
.cb dl,
.cb dd {
  margin: 0;
}
.cb figcaption {
  margin-bottom: 8px;
  font-size: 14px;
  font-weight: 600;
}
.cb dl {
  display: grid;
  gap: 8px;
}
.cb-bar {
  display: grid;
  grid-template-columns: 56px minmax(0, 1fr);
  align-items: center;
  font-size: 13px;
}
.cb dt {
  font-weight: 400;
  color: var(--vp-c-text-2);
}
.cb dd {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 56px;
  align-items: center;
}
.cb-fill {
  display: block;
  height: 14px;
  border-radius: 0 4px 4px 0;
  background: var(--vp-c-gray-1);
}
.cb-fill.cb-kumiki {
  background: var(--vp-c-brand-1);
}
.cb-value {
  text-align: right;
  font-variant-numeric: tabular-nums;
}
</style>
