/** Release notes shown in the app, newest first. The top entry is the current version (same as package.json). */
export const RELEASES: ReadonlyArray<{ version: string; date: string; changes: string[] }> = [
  {
    version: '1.2.0',
    date: '2027-01-01',
    changes: [
      '積木與腳位互相對照：點積木會亮起電路上的腳位，點腳位會亮起使用它的積木',
      '手機與小平板版面：元件庫可收合，工具列不再蓋住積木',
      '右上角顯示版本與更新內容',
    ],
  },
  {
    version: '1.1.0',
    date: '2026-12-31',
    changes: [
      '元件插上麵包板就導通',
      '電路模擬的復原／重做',
      '用連結分享積木與電路',
      '接線檢查，執行或單步時自動檢查',
      '電路模擬支援觸控操作',
    ],
  },
  {
    version: '1.0.0',
    date: '2026-12-31',
    changes: [
      '線上版可離線使用，並提示新版本',
      '積木「複製單個」與「以下複製」',
      '麵包板 4 種尺寸、接線可直接改接',
      '3 腳可變電阻、1–8 通道示波器',
    ],
  },
];

export const APP_VERSION = RELEASES[0].version;
