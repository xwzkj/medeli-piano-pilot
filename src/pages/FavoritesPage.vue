<script setup>
import { ref } from "vue";
import {
  Archive,
  Plus,
  Bookmark,
  BookmarkPlus,
  ArrowUpRight,
  Pencil,
  Trash2,
} from "lucide-vue-next";
const { studio } = defineProps({ studio: Object }),
  s = studio.state,
  bank = ref(0);
function edit(i, type) {
  s.saveIndex = i;
  s.dialog = type;
}
function voice(id) {
  return (
    studio.catalog.voices.find((v) => v.id === id)?.name_zh || `音色 ${id}`
  );
}
</script>
<template>
  <section class="panel fav-panel">
    <div class="library-head">
      <div class="section-heading">
        <span class="icon-tile"><Archive :size="20" /></span>
        <div>
          <h2>记忆库</h2>
          <span class="subtle"
            >已使用 {{ s.slots.filter(Boolean).length }} / 16 个位置</span
          >
        </div>
      </div>
      <button class="primary small" @click="studio.openSave()">
        <BookmarkPlus :size="16" />保存当前音色
      </button>
    </div>
    <div class="bank-tabs">
      <button
        v-for="(b, i) in ['A', 'B', 'C', 'D']"
        :key="b"
        :class="{ chosen: bank === i }"
        :aria-label="`记忆库 ${b}`"
        :aria-pressed="bank === i"
        @click="bank = i"
      >
        <span class="bank-label-prefix">记忆</span>库 {{ b }}
      </button>
    </div>
    <div class="slots-grid">
      <article
        v-for="n in 4"
        :key="n"
        class="slot"
        :class="{ occupied: s.slots[bank * 4 + n - 1] }"
      >
        <div class="slot-top">
          <span>{{ "ABCD"[bank] }} · 0{{ n }}</span
          ><Bookmark :size="17" />
        </div>
        <template v-if="s.slots[bank * 4 + n - 1]"
          ><h3>{{ s.slots[bank * 4 + n - 1].name }}</h3>
          <p>
            {{ voice(s.slots[bank * 4 + n - 1].params.voiceR1) }} ·
            {{ s.slots[bank * 4 + n - 1].params.tuning }} Hz
          </p>
          <div class="slot-actions">
            <button
              class="chip-button"
              @click="studio.recallSlot(bank * 4 + n - 1)"
            >
              调用配置<ArrowUpRight :size="14" /></button
            ><button
              class="round-icon"
              aria-label="重命名"
              @click="edit(bank * 4 + n - 1, 'rename')"
            >
              <Pencil /></button
            ><button
              class="round-icon"
              aria-label="删除收藏"
              @click="edit(bank * 4 + n - 1, 'delete')"
            >
              <Trash2 />
            </button></div></template
        ><button
          v-else
          class="empty-slot"
          @click="studio.openSave(bank * 4 + n - 1)"
        >
          <Plus :size="22" />保存到此位置
        </button>
      </article>
    </div>
  </section>
</template>
