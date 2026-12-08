<script setup>
import { ref, computed, watch } from "vue";
import {
  Search,
  ListMusic,
  ChevronLeft,
  ChevronRight,
  SlidersHorizontal,
  Check,
  Music2,
  AudioLines,
  Disc3,
  Piano,
  Drum,
} from "lucide-vue-next";
const props = defineProps({ items: Array, selected: Number, kind: String });
const emit = defineEmits(["select"]);
const query = ref(""),
  group = ref(""),
  page = ref(1),
  size = 6;
const groups = computed(() => [...new Set(props.items.map((x) => x.group_zh))]);
const isSong = computed(() => props.kind === "song");
const filtered = computed(() =>
  props.items.filter(
    (x) =>
      (!group.value || x.group_zh === group.value) &&
      [x.name_en, x.name_zh, x.id].some((v) =>
        String(v).toLowerCase().includes(query.value.trim().toLowerCase()),
      ),
  ),
);
const pages = computed(() =>
  Math.max(1, Math.ceil(filtered.value.length / size)),
);
const rows = computed(() =>
  filtered.value.slice((page.value - 1) * size, page.value * size),
);
watch([query, group, () => props.items], () => (page.value = 1));
const icons = [AudioLines, Drum, Disc3, Music2, Piano];
const index = (i) => String(i).padStart(3, "0");
</script>
<template>
  <section class="library panel">
    <header class="library-head">
      <div class="section-heading">
        <span class="icon-tile"><ListMusic :size="22" /></span>
        <div>
          <h2>{{ isSong ? "曲目库" : "节奏库" }}</h2>
          <span class="subtle"
            >{{ items.length }} {{ isSong ? "首曲目" : "个节奏" }}<i>·</i
            >{{ groups.length }} 个分类</span
          >
        </div>
      </div>
      <label class="search"
        ><Search :size="16" /><input
          type="search"
          v-model="query"
          :placeholder="isSong ? '搜索曲目…' : '搜索节奏…'"
          :aria-label="isSong ? '搜索曲目' : '搜索节奏'"
      /></label>
    </header>
    <div class="filters">
      <button :class="{ chosen: !group }" @click="group = ''">全部</button
      ><button
        v-for="name in groups.slice(0, 4)"
        :key="name"
        :class="{ chosen: group === name }"
        @click="group = name"
      >
        {{ name }}</button
      ><label
        v-if="groups.length > 4"
        class="more-filter"
        :class="{ chosen: group && !groups.slice(0, 4).includes(group) }"
        ><SlidersHorizontal :size="13" />{{
          group && !groups.slice(0, 4).includes(group) ? group : "更多分类"
        }}<select v-model="group" aria-label="选择节奏分类">
          <option value="">全部分类</option>
          <option v-for="name in groups" :key="name">{{ name }}</option>
        </select></label
      >
    </div>
    <div class="lib-table" role="list">
      <div class="lib-labels">
        <span>编号</span><span>{{ isSong ? "曲目名称" : "节奏名称" }}</span
        ><span>分类</span><span></span>
      </div>
      <button
        v-for="item in rows"
        :key="item.id"
        role="listitem"
        class="lib-row"
        :class="{ active: item.id === selected }"
        @click="emit('select', item)"
      >
        <span class="lib-id">{{ index(item.id) }}</span
        ><span class="lib-name"
          ><span class="cover" :class="'c' + ((item.id - 1) % 5)"
            ><component :is="icons[(item.id - 1) % 5]" :size="17" /></span
          ><span
            ><b>{{ item.name_zh || item.name_en }}</b
            ><small>{{ item.name_en }}</small></span
          ></span
        ><span class="lib-cat">{{ item.group_zh }}</span
        ><span class="row-indicator"
          ><Check v-if="item.id === selected" :size="15" /><ChevronRight
            v-else
            :size="15"
        /></span>
      </button>
      <div v-if="!rows.length" class="empty">
        没有找到匹配的{{ isSong ? "曲目" : "节奏" }}。<button
          class="text-btn"
          @click="
            query = '';
            group = '';
          "
        >
          清除筛选
        </button>
      </div>
    </div>
    <footer class="lib-footer">
      <span
        >{{
          filtered.length
            ? `${(page - 1) * size + 1}–${Math.min(page * size, filtered.length)}`
            : "0"
        }}
        / {{ filtered.length }}</span
      >
      <div>
        <button
          class="round-icon"
          :disabled="page === 1"
          aria-label="上一页"
          @click="page--"
        >
          <ChevronLeft /></button
        ><span>{{ page }} / {{ pages }}</span
        ><button
          class="round-icon"
          :disabled="page >= pages"
          aria-label="下一页"
          @click="page++"
        >
          <ChevronRight />
        </button>
      </div>
    </footer>
  </section>
</template>
