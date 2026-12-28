import * as Blockly from 'blockly';

const LINE_HEIGHT = 18;
const PADDING_X = 10;
const PADDING_Y = 8;
const MIN_WIDTH = 110;

/**
 * Custom Blockly v11 multiline text input field with Enter-to-newline support.
 * Renders each line as an SVG <text> row on the block and opens an inline <textarea> when editing.
 */
export class FieldMultilineText extends Blockly.FieldTextInput {
  private textGroup_: SVGGElement | null = null;

  constructor(
    value?: string | typeof Blockly.Field.SKIP_SETUP,
    validator?: Blockly.FieldTextInputValidator | null,
    config?: Blockly.FieldTextInputConfig,
  ) {
    super(value, validator, config);
  }

  static override fromJson(
    options: Blockly.FieldTextInputFromJsonConfig,
  ): FieldMultilineText {
    const text = Blockly.utils.parsing.replaceMessageReferences(options.text ?? '');
    return new FieldMultilineText(text, undefined, options);
  }

  override initView(): void {
    this.createBorderRect_();
    this.textGroup_ = Blockly.utils.dom.createSvgElement(
      Blockly.utils.Svg.G,
      { class: 'blocklyEditableText blocklyMultilineTextGroup' },
      this.fieldGroup_,
    );
  }

  protected override render_(): void {
    if (!this.textGroup_) {
      super.render_();
      return;
    }

    // Clear previous SVG text rows
    while (this.textGroup_.firstChild) {
      this.textGroup_.removeChild(this.textGroup_.firstChild);
    }

    const rawText = String(this.getValue() ?? '');
    const lines = rawText.replace(/\r\n/g, '\n').split('\n');
    const displayLines = lines.length > 0 ? lines : [''];

    let maxLineWidth = 0;
    for (let i = 0; i < displayLines.length; i++) {
      const lineText = displayLines[i] === '' ? ' ' : displayLines[i];
      const textEl = Blockly.utils.dom.createSvgElement(
        Blockly.utils.Svg.TEXT,
        {
          class: 'blocklyText blocklyMultilineText',
          x: PADDING_X,
          y: PADDING_Y + LINE_HEIGHT * (i + 1) - 4,
        },
        this.textGroup_,
      );
      textEl.textContent = lineText;

      let measured = 0;
      try {
        measured = Blockly.utils.dom.getTextWidth(textEl);
      } catch {
        measured = lineText.length * 10;
      }
      if (measured > maxLineWidth) {
        maxLineWidth = measured;
      }
    }

    const width = Math.max(MIN_WIDTH, Math.ceil(maxLineWidth + PADDING_X * 2));
    const height = Math.max(LINE_HEIGHT + PADDING_Y * 2, displayLines.length * LINE_HEIGHT + PADDING_Y * 2);

    this.size_.width = width;
    this.size_.height = height;

    if (this.borderRect_) {
      this.borderRect_.setAttribute('width', String(width));
      this.borderRect_.setAttribute('height', String(height));
      this.borderRect_.setAttribute('rx', '6');
      this.borderRect_.setAttribute('ry', '6');
    }

    this.positionBorderRect_();
  }

  protected override widgetCreate_(): HTMLTextAreaElement {
    const div = Blockly.WidgetDiv.getDiv();
    const textarea = document.createElement('textarea');
    textarea.className = 'blocklyHtmlInput blocklyMultilineInput';
    textarea.setAttribute('spellcheck', String(this.spellcheck_));
    textarea.value = this.getEditorText_(this.value_);

    if (div) {
      div.appendChild(textarea);
    }

    // Cast to satisfy FieldInput's HTMLInputElement field typing while using textarea
    this.htmlInput_ = textarea as unknown as HTMLInputElement;
    this.bindInputEvents_(textarea);

    // Auto-resize editor as user types or inserts newlines
    textarea.addEventListener('input', () => {
      this.setEditorValue_(textarea.value);
      this.resizeEditor_();
    });

    return textarea;
  }

  protected override onHtmlInputKeyDown_(e: KeyboardEvent): void {
    // Allow plain Enter to insert newlines inside the textarea!
    if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) {
      e.stopPropagation();
      return;
    }

    // Ctrl+Enter / Cmd+Enter commits and closes the multiline editor
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      e.stopPropagation();
      Blockly.WidgetDiv.hide();
      return;
    }

    super.onHtmlInputKeyDown_(e);
  }

  protected override resizeEditor_(): void {
    const div = Blockly.WidgetDiv.getDiv();
    const textarea = this.htmlInput_ as unknown as HTMLTextAreaElement | null;
    if (!div || !textarea) return;

    const bBox = this.getScaledBBox();
    const scale = this.workspace_?.getScale() ?? 1;
    const lines = textarea.value.replace(/\r\n/g, '\n').split('\n');
    const longest = lines.reduce((m, l) => Math.max(m, l.length), 12);

    const width = Math.max(bBox.getWidth(), Math.min(420, Math.max(210, longest * 11 * scale)));
    const height = Math.max(
      bBox.getHeight(),
      Math.min(260, Math.max(76, (lines.length * LINE_HEIGHT + 24) * scale)),
    );

    div.style.width = `${Math.ceil(width)}px`;
    div.style.height = `${Math.ceil(height)}px`;
    div.style.left = `${bBox.left}px`;
    div.style.top = `${bBox.top}px`;

    textarea.style.width = '100%';
    textarea.style.height = '100%';
    textarea.style.fontSize = `${Math.max(12, Math.round(13 * scale))}px`;
  }
}
