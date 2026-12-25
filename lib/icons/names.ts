/**
 * Every Material Symbols icon the app may show; app/icon-font.css holds exactly these.
 * To use another one, add it here and run `node scripts/build-icon-font.mjs`.
 */
export const ICON_NAMES = [
  'add', 'add_a_photo', 'add_box', 'arrow_back', 'arrow_forward', 'arrow_upward', 'bar_chart', 'block', 'bolt',
  'campaign', 'chat', 'chat_bubble', 'check', 'check_circle', 'checkroom', 'chevron_left', 'chevron_right',
  'cleaning_services', 'close', 'cloud', 'content_copy', 'conversion_path', 'credit_card', 'dark_mode', 'dashboard', 'database',
  'delete', 'delete_sweep', 'description', 'discover_tune', 'download', 'error', 'expand_less', 'expand_more',
  'favorite', 'flight_takeoff', 'gavel', 'grid_view', 'groups', 'handshake', 'help_outline', 'home',
  'home_app_logo', 'image', 'info', 'inventory_2', 'ios_share', 'laptop_mac', 'local_mall', 'location_on',
  'lock', 'mail', 'map', 'mark_email_unread', 'menu', 'more_horiz', 'more_vert', 'my_location', 'network_check',
  'notifications', 'notifications_active', 'open_in_new', 'person', 'pin_drop', 'play_arrow',
  'power_settings_new', 'progress_activity', 'psychology', 'receipt_long', 'refresh', 'replay', 'router',
  'save', 'schedule', 'search', 'sell', 'send', 'settings', 'share', 'shield', 'smartphone', 'source', 'speed',
  'storage', 'storefront', 'swap_horiz', 'sync', 'terminal', 'touch_app', 'translate', 'tune', 'verified',
  'view_carousel', 'visibility', 'visibility_off', 'warning',
] as const;

export type IconName = (typeof ICON_NAMES)[number];
