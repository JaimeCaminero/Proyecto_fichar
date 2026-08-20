/**
 * Iconos en línea, trazo de 1,7px y `currentColor`: heredan el color del texto
 * que acompañan, así que no hacen falta variantes por tema ni por estado.
 * Van todos en el mismo lienzo de 24 para que el peso óptico sea uniforme.
 */
function Icon({ size = 17, children, ...rest }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...rest}
    >
      {children}
    </svg>
  );
}

export const IconClock = (p) => (
  <Icon {...p}><circle cx="12" cy="12" r="9" /><path d="M12 7.5V12l3 1.8" /></Icon>
);
export const IconPlay = (p) => (
  <Icon {...p}><path d="M8 5.5v13l11-6.5-11-6.5Z" /></Icon>
);
export const IconPause = (p) => (
  <Icon {...p}><path d="M9.5 5v14M14.5 5v14" /></Icon>
);
export const IconStop = (p) => (
  <Icon {...p}><rect x="6" y="6" width="12" height="12" rx="2" /></Icon>
);
export const IconUsers = (p) => (
  <Icon {...p}>
    <path d="M16 20v-1.5a3.5 3.5 0 0 0-3.5-3.5h-4A3.5 3.5 0 0 0 5 18.5V20" />
    <circle cx="10.5" cy="8" r="3.5" /><path d="M17 11.5a3 3 0 1 0-1.6-5.5M19 20v-1a3 3 0 0 0-2-2.8" />
  </Icon>
);
export const IconBuilding = (p) => (
  <Icon {...p}>
    <path d="M4 20h16M6 20V5a1 1 0 0 1 1-1h7a1 1 0 0 1 1 1v15M15 20V9h2.5a1 1 0 0 1 1 1v10" />
    <path d="M9 8h3M9 12h3M9 16h3" />
  </Icon>
);
export const IconEdit = (p) => (
  <Icon {...p}>
    <path d="M12.5 5.5H6a1.5 1.5 0 0 0-1.5 1.5v11A1.5 1.5 0 0 0 6 19.5h11a1.5 1.5 0 0 0 1.5-1.5v-6.5" />
    <path d="M17 3.8 20.2 7 12.6 14.6l-3.4.5.5-3.4L17 3.8Z" />
  </Icon>
);
export const IconShield = (p) => (
  <Icon {...p}>
    <path d="M12 3.5 5.5 6v6c0 4 2.9 7.2 6.5 8.5 3.6-1.3 6.5-4.5 6.5-8.5V6L12 3.5Z" />
    <path d="M9.2 12.2l2 2 3.6-3.9" />
  </Icon>
);
export const IconFile = (p) => (
  <Icon {...p}>
    <path d="M14 3.5H7.5A1.5 1.5 0 0 0 6 5v14a1.5 1.5 0 0 0 1.5 1.5h9A1.5 1.5 0 0 0 18 19V7.5L14 3.5Z" />
    <path d="M13.8 3.7V8h4.1M9 13h6M9 16.5h4" />
  </Icon>
);
export const IconDownload = (p) => (
  <Icon {...p}><path d="M12 4v10.5M8 11l4 4 4-4M5 19.5h14" /></Icon>
);
export const IconLogout = (p) => (
  <Icon {...p}><path d="M14 6.5V5a1.5 1.5 0 0 0-1.5-1.5H6A1.5 1.5 0 0 0 4.5 5v14A1.5 1.5 0 0 0 6 20.5h6.5A1.5 1.5 0 0 0 14 19v-1.5M10 12h10M17 9l3 3-3 3" /></Icon>
);
export const IconCheck = (p) => (
  <Icon {...p}><path d="M5 12.8 9.3 17 19 6.8" /></Icon>
);
export const IconCheckCircle = (p) => (
  <Icon {...p}><circle cx="12" cy="12" r="9" /><path d="M8.3 12.3l2.6 2.5 4.8-5.3" /></Icon>
);
export const IconAlert = (p) => (
  <Icon {...p}><path d="M12 4.5 3.2 19.5h17.6L12 4.5Z" /><path d="M12 10v4M12 17h.01" /></Icon>
);
export const IconInfo = (p) => (
  <Icon {...p}><circle cx="12" cy="12" r="9" /><path d="M12 11v5.5M12 7.8h.01" /></Icon>
);
export const IconX = (p) => (
  <Icon {...p}><path d="M6.5 6.5l11 11M17.5 6.5l-11 11" /></Icon>
);
export const IconMail = (p) => (
  <Icon {...p}><rect x="3.5" y="5.5" width="17" height="13" rx="1.8" /><path d="M4.2 7.2 12 12.8l7.8-5.6" /></Icon>
);
export const IconKey = (p) => (
  <Icon {...p}><circle cx="8" cy="15.5" r="3.5" /><path d="M10.6 13 19 4.6M16.4 7.2l2 2M14.2 9.4l1.6 1.6" /></Icon>
);
export const IconRefresh = (p) => (
  <Icon {...p}><path d="M19.5 12a7.5 7.5 0 1 1-2.4-5.5M20 4.5V9h-4.5" /></Icon>
);
export const IconInbox = (p) => (
  <Icon {...p}>
    <path d="M3.5 13.5 6 5.8A1.5 1.5 0 0 1 7.4 4.8h9.2A1.5 1.5 0 0 1 18 5.8l2.5 7.7v4.2a1.5 1.5 0 0 1-1.5 1.5H5a1.5 1.5 0 0 1-1.5-1.5v-4.2Z" />
    <path d="M3.5 13.5H8l1.2 2.3h5.6l1.2-2.3h4.5" />
  </Icon>
);
export const IconArrowLeft = (p) => (
  <Icon {...p}><path d="M19 12H5M10.5 6.5 5 12l5.5 5.5" /></Icon>
);
export const IconMenu = (p) => (
  <Icon {...p}><path d="M4 7h16M4 12h16M4 17h16" /></Icon>
);
export const IconGauge = (p) => (
  <Icon {...p}>
    <path d="M4 17a8.5 8.5 0 1 1 16 0" /><path d="M12 17l4-5" /><circle cx="12" cy="17" r="1.4" />
  </Icon>
);
export const IconSettings = (p) => (
  <Icon {...p}>
    <circle cx="12" cy="12" r="2.8" />
    <path d="M12 3.5v2.2M12 18.3v2.2M4.9 4.9l1.6 1.6M17.5 17.5l1.6 1.6M3.5 12h2.2M18.3 12h2.2M4.9 19.1l1.6-1.6M17.5 6.5l1.6-1.6" />
  </Icon>
);
export const IconCalendarPlus = (p) => (
  <Icon {...p}>
    <rect x="3.5" y="5.5" width="17" height="15" rx="2" />
    <path d="M3.5 10h17M8 3.5v3.5M16 3.5v3.5M12 13v4.5M9.75 15.25h4.5" />
  </Icon>
);
export const IconHistory = (p) => (
  <Icon {...p}><path d="M3.5 12a8.5 8.5 0 1 0 2.7-6.2M3.5 4.5V10H9" /><path d="M12 8v4.3l3 1.8" /></Icon>
);
export const IconTrash = (p) => (
  <Icon {...p}>
    <path d="M4 7h16M9.5 7V5.2a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1V7" />
    <path d="M6.5 7l.8 11.3a1.7 1.7 0 0 0 1.7 1.6h6a1.7 1.7 0 0 0 1.7-1.6L17.5 7" />
    <path d="M10.5 11v5.5M13.5 11v5.5" />
  </Icon>
);
export const IconBan = (p) => (
  <Icon {...p}><circle cx="12" cy="12" r="8.5" /><path d="M6 18 18 6" /></Icon>
);
