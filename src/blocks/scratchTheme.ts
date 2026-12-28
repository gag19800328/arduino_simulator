import * as Blockly from 'blockly';

/**
 * Scratch 3.0 color palette and Blockly Zelos theme.
 */
export const SCRATCH_COLORS = {
  events: { primary: '#FFBF00', secondary: '#E6AC00', tertiary: '#CC9900' },
  control: { primary: '#FFAB19', secondary: '#EC9C13', tertiary: '#CF8B17' },
  arduinoBase: { primary: '#00979D', secondary: '#008184', tertiary: '#006A6D' },
  pins: { primary: '#4C97FF', secondary: '#4280D7', tertiary: '#3373CC' },
  sensors: { primary: '#5CB1D6', secondary: '#47A8D1', tertiary: '#2E8EB8' },
  serial: { primary: '#9966FF', secondary: '#855CD6', tertiary: '#774DCB' },
  operators: { primary: '#59C059', secondary: '#46B946', tertiary: '#389438' },
  variables: { primary: '#FF8C1A', secondary: '#FF8000', tertiary: '#DB6E00' },
  functions: { primary: '#FF6680', secondary: '#FF4D6A', tertiary: '#FF3355' },
  board5016b: { primary: '#10B981', secondary: '#059669', tertiary: '#047857' },
  comments: { primary: '#64748B', secondary: '#475569', tertiary: '#334155' },
} as const;

export const scratchZelosTheme = Blockly.Theme.defineTheme('scratchZelosArduino', {
  name: 'scratchZelosArduino',
  base: Blockly.Themes.Zelos,
  blockStyles: {
    events_blocks: {
      colourPrimary: SCRATCH_COLORS.events.primary,
      colourSecondary: SCRATCH_COLORS.events.secondary,
      colourTertiary: SCRATCH_COLORS.events.tertiary,
      hat: 'cap',
    },
    control_blocks: {
      colourPrimary: SCRATCH_COLORS.control.primary,
      colourSecondary: SCRATCH_COLORS.control.secondary,
      colourTertiary: SCRATCH_COLORS.control.tertiary,
    },
    pins_blocks: {
      colourPrimary: SCRATCH_COLORS.pins.primary,
      colourSecondary: SCRATCH_COLORS.pins.secondary,
      colourTertiary: SCRATCH_COLORS.pins.tertiary,
    },
    sensors_blocks: {
      colourPrimary: SCRATCH_COLORS.sensors.primary,
      colourSecondary: SCRATCH_COLORS.sensors.secondary,
      colourTertiary: SCRATCH_COLORS.sensors.tertiary,
    },
    serial_blocks: {
      colourPrimary: SCRATCH_COLORS.serial.primary,
      colourSecondary: SCRATCH_COLORS.serial.secondary,
      colourTertiary: SCRATCH_COLORS.serial.tertiary,
    },
    operators_blocks: {
      colourPrimary: SCRATCH_COLORS.operators.primary,
      colourSecondary: SCRATCH_COLORS.operators.secondary,
      colourTertiary: SCRATCH_COLORS.operators.tertiary,
    },
    variable_blocks: {
      colourPrimary: SCRATCH_COLORS.variables.primary,
      colourSecondary: SCRATCH_COLORS.variables.secondary,
      colourTertiary: SCRATCH_COLORS.variables.tertiary,
    },
    procedure_blocks: {
      colourPrimary: SCRATCH_COLORS.functions.primary,
      colourSecondary: SCRATCH_COLORS.functions.secondary,
      colourTertiary: SCRATCH_COLORS.functions.tertiary,
      hat: 'cap',
    },
    board5016b_blocks: {
      colourPrimary: SCRATCH_COLORS.board5016b.primary,
      colourSecondary: SCRATCH_COLORS.board5016b.secondary,
      colourTertiary: SCRATCH_COLORS.board5016b.tertiary,
    },
    comments_blocks: {
      colourPrimary: SCRATCH_COLORS.comments.primary,
      colourSecondary: SCRATCH_COLORS.comments.secondary,
      colourTertiary: SCRATCH_COLORS.comments.tertiary,
    },
  },
  categoryStyles: {
    events_category: { colour: SCRATCH_COLORS.events.primary },
    control_category: { colour: SCRATCH_COLORS.control.primary },
    arduino_base_category: { colour: SCRATCH_COLORS.arduinoBase.primary },
    pins_category: { colour: SCRATCH_COLORS.pins.primary },
    sensors_category: { colour: SCRATCH_COLORS.sensors.primary },
    serial_category: { colour: SCRATCH_COLORS.serial.primary },
    operators_category: { colour: SCRATCH_COLORS.operators.primary },
    variables_category: { colour: SCRATCH_COLORS.variables.primary },
    functions_category: { colour: SCRATCH_COLORS.functions.primary },
    board5016b_category: { colour: SCRATCH_COLORS.board5016b.primary },
    comments_category: { colour: SCRATCH_COLORS.comments.primary },
  },
  componentStyles: {
    workspaceBackgroundColour: '#F8FAFC',
    toolboxBackgroundColour: '#FFFFFF',
    toolboxForegroundColour: '#334155',
    flyoutBackgroundColour: '#F1F5F9',
    flyoutForegroundColour: '#1E293B',
    flyoutOpacity: 0.96,
    scrollbarColour: '#CBD5E1',
    insertionMarkerColour: '#4C97FF',
    insertionMarkerOpacity: 0.35,
    cursorColour: '#4C97FF',
  },
  fontStyle: {
    family: '"Noto Sans TC", "Microsoft JhengHei", "PingFang TC", system-ui, sans-serif',
    weight: '600',
    size: 12,
  },
  startHats: true,
});

/**
 * Apply Traditional Chinese (zh-Hant) UI strings for built-in Blockly blocks
 * (Variables, Procedures, context menus, etc.).
 */
export function applyTraditionalChineseMessages(): void {
  Object.assign(Blockly.Msg, {
    // Context menu
    DUPLICATE_BLOCK: '複製積木',
    DELETE_BLOCK: '刪除積木',
    DELETE_X_BLOCKS: '刪除 %1 個積木',
    DELETE_ALL_BLOCKS: '確定要刪除全部 %1 個積木嗎？',
    CLEAN_UP: '整理積木',
    COLLAPSE_BLOCK: '收合積木',
    COLLAPSE_ALL: '收合全部積木',
    EXPAND_BLOCK: '展開積木',
    EXPAND_ALL: '展開全部積木',
    DISABLE_BLOCK: '停用積木',
    ENABLE_BLOCK: '啟用積木',
    ADD_COMMENT: '新增註解',
    REMOVE_COMMENT: '移除註解',
    UNDO: '復原',
    REDO: '重做',

    // Variables
    NEW_VARIABLE: '建立新變數...',
    NEW_VARIABLE_TITLE: '新變數名稱：',
    RENAME_VARIABLE: '重新命名變數...',
    RENAME_VARIABLE_TITLE: '將所有「%1」變數重新命名為：',
    DELETE_VARIABLE: '刪除「%1」變數',
    DELETE_VARIABLE_CONFIRMATION: '確定要刪除變數「%2」（目前使用 %1 次）？',
    VARIABLES_SET: '變數 %1 設為 %2',
    VARIABLES_DEFAULT_NAME: '數值',
    MATH_CHANGE_TITLE: '變數 %1 改變 %2',

    // Procedures / Custom Blocks
    CONTROLS_IF_MSG_IF: '如果',
    PROCEDURES_DEFNORETURN_TITLE: '定義函式',
    PROCEDURES_DEFNORETURN_PROCEDURE: '我的積木',
    PROCEDURES_BEFORE_PARAMS: '參數：',
    PROCEDURES_CALL_BEFORE_PARAMS: '參數：',
    PROCEDURES_DEFNORETURN_DO: '',
    PROCEDURES_DEFRETURN_TITLE: '定義回傳函式',
    PROCEDURES_DEFRETURN_PROCEDURE: '計算函式',
    PROCEDURES_DEFRETURN_DO: '',
    PROCEDURES_DEFRETURN_RETURN: '回傳',
    PROCEDURES_CALLNORETURN_HELPURL: '',
    PROCEDURES_CALLRETURN_HELPURL: '',
    PROCEDURES_MUTATORCONTAINER_TITLE: '參數列表',
    PROCEDURES_MUTATORARG_TITLE: '參數名稱：',
    PROCEDURES_CREATE_DO: '建立「%1」呼叫積木',
    PROCEDURES_IFRETURN_TOOLTIP: '在「定義函式」或「定義回傳函式」內使用：條件成立時提前回傳數值或結束函式',
    PROCEDURES_IFRETURN_WARNING: '警告：此「如果…回傳」積木只能放在「定義函式」或「定義回傳函式」內部使用。',
    PROCEDURES_ALLOW_STATEMENTS: '允許陳述句',
    UNNAMED_KEY: '未命名',
  });
}
