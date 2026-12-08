<script setup>
import { computed, ref, watch } from "vue";
import { Check, ChevronDown, Search } from "lucide-vue-next";

const props = defineProps({ items: Array, selected: Number, kind: String });
const emit = defineEmits(["select"]);
const query = ref("");
const category = ref("");
const scroll = ref(null);
const search = ref(null);
const isSong = computed(() => props.kind === "song");
const label = computed(() => isSong.value ? "曲目" : "节奏");

const categories = computed(() => {
  const byGroup = new Map();
  for (const item of props.items) {
    if (!byGroup.has(item.group)) {
      byGroup.set(item.group, { id: item.group, name: item.group_zh, items: [] });
    }
    byGroup.get(item.group).items.push(item);
  }
  return [...byGroup.values()];
});
const sections = computed(() => {
  const term = query.value.trim().toLowerCase();
  return categories.value
    .filter((section) => !category.value || section.id === category.value)
    .map((section) => ({
      ...section,
      items: section.items.filter((item) => [item.name_zh, item.name_en, item.id].some(
        (value) => String(value ?? "").toLowerCase().includes(term),
      )),
    }))
    .filter((section) => section.items.length);
});
const count = computed(() => sections.value.reduce((sum, section) => sum + section.items.length, 0));

watch(categories, (next) => {
  if (!next.some((section) => section.id === category.value)) category.value = "";
});
watch([query, category, () => props.items], () => {
  if (scroll.value) scroll.value.scrollTop = 0;
});

function resetFilters() {
  query.value = "";
  category.value = "";
  search.value?.focus();
}
</script>

<template>
  <section class="catalog panel library-panel" :aria-label="`${label}库`">
    <header class="catalog-head">
      <div class="catalog-title">
        <h2>{{ label }}库</h2>
        <span>{{ count }} {{ isSong ? "首" : "个" }}</span>
      </div>
      <div class="catalog-tools">
        <label class="catalog-search">
          <Search :size="20" aria-hidden="true" />
          <input ref="search" v-model="query" type="search" :placeholder="`搜索${label}`" :aria-label="`搜索${label}`" />
        </label>
        <div v-if="categories.length > 1" class="catalog-category" :class="{ 'is-filtered': category }">
          <select v-model="category" aria-label="按分类筛选">
            <option value="">全部分类</option>
            <option v-for="section in categories" :key="section.id" :value="section.id">{{ section.name }}</option>
          </select>
          <ChevronDown :size="17" aria-hidden="true" />
        </div>
      </div>
    </header>

    <div v-if="sections.length" ref="scroll" class="catalog-scroll" role="region" :aria-label="`${label}列表`" tabindex="0">
      <section v-for="section in sections" :key="section.id" class="catalog-section">
        <h3>{{ section.name }}</h3>
        <ul role="list">
          <li v-for="item in section.items" :key="item.id">
            <button type="button" class="catalog-row" :aria-pressed="item.id === selected" @click="emit('select', item)">
              <span class="row-number">{{ String(item.id).padStart(3, "0") }}</span>
              <span class="row-copy">
                <b>{{ item.name_zh || item.name_en }}</b>
                <small v-if="item.name_zh && item.name_en && item.name_zh !== item.name_en">{{ item.name_en }}</small>
              </span>
              <span class="row-state" aria-hidden="true"><Check v-if="item.id === selected" :size="21" /></span>
            </button>
          </li>
        </ul>
      </section>
    </div>
    <div v-else class="catalog-empty">
      <p role="status">没有找到匹配的{{ label }}。</p>
      <button v-if="query || category" type="button" @click="resetFilters">清除筛选</button>
    </div>
  </section>
</template>

<style scoped>
.catalog-category {
  border-radius: 100px;
  background: var(--surface-container-high);
  color: var(--on-surface-variant);
}
.catalog-category select {
  width: 100%;
  min-width: 0;
  min-height: 44px;
  border: 0;
  background: transparent;
  color: inherit;
}
.catalog-category {
  position: relative;
  flex: 0 1 156px;
  min-width: 108px;
}
.catalog-category select {
  appearance: none;
  padding-inline: 12px 30px;
  border-radius: inherit;
  text-overflow: ellipsis;
  font-weight: 600;
  cursor: pointer;
}
.catalog-category > svg {
  position: absolute;
  inset-inline-end: 10px;
  top: 50%;
  transform: translateY(-50%);
  pointer-events: none;
}
.catalog-scroll:focus-visible {
  outline: 2px solid var(--green);
  outline-offset: 2px;
}
.catalog-scroll, .catalog-empty {
  border-radius: 20px;
  background: var(--surface-container-lowest);
}
.catalog-scroll {
  max-height: clamp(270px, 57dvh, 520px);
  overflow-y: auto;
  scrollbar-width: thin;
  scrollbar-color: var(--palette-outline, #89998b) transparent;
  scroll-padding-top: 44px;
  padding: 0 8px 8px;
}
.catalog-section h3 {
  position: sticky;
  z-index: 1;
  top: 0;
  display: flex;
  align-items: center;
  min-height: 44px;
  padding: 4px 16px 0;
  background: var(--surface-container-lowest);
  color: var(--green);
  font-size: 13px;
  font-weight: 700;
}
.catalog-section + .catalog-section { margin-top: 12px; }
.catalog-section ul { list-style: none; margin: 0; padding: 0; }
.catalog-row {
  display: grid;
  grid-template-columns: 40px minmax(0, 1fr) 24px;
  align-items: center;
  gap: 12px;
  width: 100%;
  min-height: 60px;
  padding: 8px 16px;
  border-radius: 14px;
  background: transparent;
  color: var(--ink);
  text-align: start;
  transition: background-color 150ms;
}
.catalog-row[aria-pressed="true"], .catalog-category.is-filtered {
  background-color: var(--secondary-container);
  color: var(--on-secondary-container);
}
@media (hover: hover) {
  .catalog-row:hover, .catalog-category:hover, .catalog-empty button:hover {
    background-image: linear-gradient(color-mix(in srgb, currentColor 8%, transparent) 0 0);
  }
}
.catalog-row:active { background-image: linear-gradient(color-mix(in srgb, currentColor 12%, transparent) 0 0); }
.catalog-row:focus-visible { outline-offset: -2px; }
.row-number, .row-copy small { color: var(--on-surface-variant); }
.row-number { font-size: 13px; font-variant-numeric: tabular-nums; }
.row-copy b, .row-copy small {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.row-copy b { font-size: 16px; font-weight: 500; line-height: 22px; }
.row-copy small { font-size: 13px; line-height: 18px; }
.catalog-row[aria-pressed="true"] b { font-weight: 700; }
.row-state { display: grid; place-items: center; }
.catalog-empty {
  display: grid;
  justify-items: center;
  gap: 6px;
  padding: 24px 12px;
  color: var(--on-surface-variant);
}
.catalog-empty button {
  min-height: 40px;
  padding-inline: 14px;
  border-radius: 100px;
  background: transparent;
  color: var(--green);
  font-weight: 600;
}
@media (max-width: 565px) {
  .catalog-category { flex-basis: 43%; }
  .catalog-scroll {
    max-height: none;
    overflow: visible;
    padding-inline: 4px;
  }
  .catalog-section h3 { position: static; border-radius: 20px; padding-inline: 12px; }
  .catalog-row { grid-template-columns: 32px minmax(0, 1fr) 22px; gap: 8px; padding-inline: 12px; }
}
</style>
