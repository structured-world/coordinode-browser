<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount, watch } from "vue";
import { EditorView, keymap, lineNumbers } from "@codemirror/view";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import {
  StreamLanguage,
  syntaxTree,
  syntaxHighlighting,
  defaultHighlightStyle,
  bracketMatching,
} from "@codemirror/language";
import { cypher } from "@codemirror/legacy-modes/mode/cypher";
import {
  autocompletion,
  acceptCompletion,
  closeCompletion,
  startCompletion,
} from "@codemirror/autocomplete";
import { suggestions, type Schema } from "../../cypher/schema";
const props = defineProps<{ schema: Schema }>();
const query = defineModel<string>({ required: true });
const emit = defineEmits<{ run: [] }>();
const root = ref<HTMLElement>();
let view: EditorView;
function run() {
  emit("run");
  return true;
}
onMounted(() => {
  view = new EditorView({
    parent: root.value!,
    doc: query.value,
    extensions: [
      EditorView.contentAttributes.of({
        "aria-label": "Cypher",
        spellcheck: "false",
      }),
      lineNumbers(),
      history(),
      StreamLanguage.define(cypher),
      syntaxHighlighting(defaultHighlightStyle),
      bracketMatching(),
      EditorView.lineWrapping,
      keymap.of([
        { key: "Ctrl-Enter", run },
        { key: "Cmd-Enter", run },
        { key: "Ctrl-Space", run: startCompletion },
        { key: "Tab", run: acceptCompletion },
        { key: "Escape", run: closeCompletion, stopPropagation: true },
        ...historyKeymap,
        ...defaultKeymap,
      ]),
      autocompletion({
        override: [
          (ctx) => {
            if (
              /string|comment/i.test(
                syntaxTree(ctx.state).resolveInner(ctx.pos, -1).name,
              )
            )
              return null;
            const word = ctx.matchBefore(/\w*/);
            if (!word) return null;
            const prefix = ctx.state.sliceDoc(0, word.from);
            if (!word.text && !ctx.explicit && !/[.:]$/.test(prefix))
              return null;
            return {
              from: word.from,
              options: suggestions(prefix, props.schema),
            };
          },
        ],
      }),
      EditorView.updateListener.of((change) => {
        if (change.docChanged) query.value = change.state.doc.toString();
      }),
    ],
  });
});
watch(query, (text) => {
  if (view.state.doc.toString() !== text)
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: text },
      selection: { anchor: text.length },
    });
});
onBeforeUnmount(() => view.destroy());
</script>
<template><section class="cn-code" ref="root" /></template>
<style scoped>
.cn-code {
  min-width: 0;
  flex: 1;
  background: #f6f9fa;
  border: var(--line);
  border-radius: 6px;
  color: #153a46;
}
.cn-code :deep(.cm-editor) {
  min-height: 68px;
  font:
    14px/1.6 ui-monospace,
    monospace;
}
.cn-code :deep(.cm-editor.cm-focused) {
  outline: 2px solid #008477;
  border-radius: 6px;
}
.cn-code :deep(.cm-scroller) {
  max-height: 30vh;
  font: inherit;
}
.cn-code :deep(.cm-content) {
  padding: 10px 6px;
}
.cn-code :deep(.cm-gutters) {
  padding-left: 6px;
  border: none;
  background: #edf3f4;
  color: #607881;
}
.cn-code :deep(.cm-tooltip-autocomplete) {
  z-index: 20;
  background: white;
  border: var(--line);
  box-shadow: 0 6px 20px #152b3922;
}
.cn-code :deep(.cm-tooltip-autocomplete li[aria-selected]) {
  background: #007569;
  color: white;
}
</style>
