<script lang="ts">
	import { onDestroy, tick } from 'svelte';
	import initSqlJs, { type Database, type SqlValue } from 'sql.js';
	import sqlWasmUrl from 'sql.js/dist/sql-wasm.wasm?url';
	import inventoryIcon from '#lib/assets/google_fonts/inventory_2_36dp_4B00F6_FILL0_wght400_GRAD0_opsz40.svg';
	import databaseIcon from '#lib/assets/google_fonts/database_24dp_141414_FILL0_wght300_GRAD0_opsz24.svg';
	import folderIcon from '#lib/assets/google_fonts/folder_24dp_141414_FILL0_wght300_GRAD0_opsz24.svg';
	import arrowDownButton from '#lib/assets/replive_icon/webp/arrow_down_button.webp';
	import chevronLeftIcon from '#lib/assets/replive_icon/svg/ic_chevron_left.svg';
	import crossIcon from '#lib/assets/replive_icon/svg/ic_cross.svg';
	import bellIcon from '#lib/assets/replive_icon/svg/ic_bell.svg';
	import calendarIcon from '#lib/assets/replive_icon/svg/ic_calendar_month.svg';
	import menuIcon from '#lib/assets/replive_icon/svg/ic_menu.svg';
	import heartIcon from '#lib/assets/replive_icon/svg/ic_heart_filled.svg';
	import defaultAvatar from '#lib/assets/replive_icon/svg/ic_default_avatar.svg';
	import playButton from '#lib/assets/replive_icon/webp/ic_play_button.webp';
	import windowIcon from '#lib/assets/replive_icon/svg/ic_window.svg';
	import cardBoxIcon from '#lib/assets/replive_icon/svg/ic_card_add.svg';
	import rewindIcon from '#lib/assets/replive_icon/svg/exo_ic_rewind.svg';
	import playCircleIcon from '#lib/assets/replive_icon/svg/exo_ic_play_circle_filled.svg';
	import pauseCircleIcon from '#lib/assets/replive_icon/svg/exo_ic_pause_circle_filled.svg';
	import skipNextIcon from '#lib/assets/replive_icon/svg/exo_ic_skip_next.svg';
	import skipPreviousIcon from '#lib/assets/replive_icon/svg/exo_ic_skip_previous.svg';

	type Row = Record<string, SqlValue>;
	type TableInfo = { name: string; columns: string[]; score: number; rowCount: number };
	type MediaCategory = 'image' | 'video' | 'thumbnail';
	type LocalMedia = { file: File; url: string; path: string; category: MediaCategory };
	type RoomInfo = { title: string; dayCount?: number; talentUserId?: string; profileImage?: string };
	type ChatMessage = {
		id: string;
		text: string;
		mine: boolean;
		time: string;
		date: string;
		viewerDate: string;
		isMedia: boolean;
		media?: LocalMedia;
		poster?: LocalMedia;
		isVideo: boolean;
		videoDurationSeconds?: number;
	};

	const fieldAliases: Record<string, string[]> = {
		text: ['message', 'message_text', 'text', 'text_content', 'content', 'body', 'msg', '本文', 'メッセージ'],
		time: ['created_at', 'timestamp', 'sent_at', 'date', 'datetime', 'time', 'create_unix_time_ms', 'send_unix_time_ms', '送信日時', '日時'],
		sender: ['sender', 'sender_id', 'user', 'user_id', 'author', 'role', 'direction', 'is_mine', 'is_chat_room_owner_message', '送信者'],
		media: ['media', 'media_path', 'file', 'file_path', 'attachment', 'image', 'video', 'url', 'image_url', 'video_url', 'video_thumbnail_jpeg_url', '画像', 'ファイル'],
		room: ['chat_room_id', 'room_id', 'conversation_id'],
		type: ['content_type', 'body_type', 'message_type', 'type']
	};

	let database: Database | null = null;
	let dbFile = $state<File | null>(null);
	let mediaFiles = $state<LocalMedia[]>([]);
	let mediaRootName = $state('');
	let tables = $state<TableInfo[]>([]);
	let tableName = $state('');
	let rows = $state<Row[]>([]);
	let columns = $state<string[]>([]);
	let roomInfo = $state<Record<string, RoomInfo>>({});
	let selectedRoom = $state('');
	let errorMessage = $state('');
	let settingsOpen = $state(false);
	let appScreen = $state<'chat' | 'profile' | 'album'>('chat');
	let isLoading = $state(false);
	let conversationTitle = $state('チャット');
	let ownValue = $state('__auto__');
	let visibleCount = $state(100);
	let chatBody = $state<HTMLElement>();
	let showScrollToLatest = $state(false);
	let textColumn = $state('');
	let timeColumn = $state('');
	let senderColumn = $state('');
	let mediaColumn = $state('');
	let roomColumn = $state('');
	let typeColumn = $state('');
	let videoColumn = $state('');
	let messageIdColumn = $state('');
	let videoDurationColumn = $state('');
	let viewerMessageId = $state('');
	let viewerOpen = $state(false);
	let viewerVideo: HTMLVideoElement | undefined = $state();
	let viewerPlaying = $state(false);
	let viewerPlaybackMode = $state(false);
	let viewerControlsVisible = $state(false);
	let viewerChromeVisible = $state(true);
	let viewerCurrentTime = $state(0);
	let viewerDuration = $state(0);
	let playbackRate = $state(1);
	let videoError = $state('');
	let galleryTransitionTargetId = $state('');
	let gallerySlideDirection = $state<-1 | 0 | 1>(0);
	let galleryTransitionActive = $state(false);
	let pointerStart: { x: number; y: number } | undefined;
	let suppressStageClick = false;
	let controlsHideTimer: ReturnType<typeof setTimeout> | undefined;

	let repeatedReferenceBasenames = $derived.by(() => {
		const counts = new Map<string, number>();
		for (const row of rows) {
			const type = typeColumn ? String(row[typeColumn] ?? '').toLocaleUpperCase() : '';
			const columnsToCheck =
				type === 'VIDEO' || type === 'MOVIE'
					? [videoColumn, textColumn]
					: type === 'IMAGE' || type === 'PHOTO'
						? [mediaColumn, textColumn]
						: [];
			const rowBasenames = new Set(
				columnsToCheck
					.filter(Boolean)
					.map((column) => mediaBasename(row[column]))
					.filter(Boolean)
			);
			for (const basename of rowBasenames) counts.set(basename, (counts.get(basename) ?? 0) + 1);
		}
		return new Set([...counts].filter(([, count]) => count > 1).map(([basename]) => basename));
	});

	let mappedRows = $derived.by(() => {
		const activeRows = roomColumn && selectedRoom
			? rows.filter((row) => String(row[roomColumn] ?? '') === selectedRoom)
			: rows;
		const normalized = activeRows.map((row, index) => {
			const rawTime = timeColumn ? row[timeColumn] : null;
			const parsedDate = parseDate(rawTime);
			const sender = senderColumn ? String(row[senderColumn] ?? '') : '';
			const type = typeColumn ? String(row[typeColumn] ?? '').toLocaleUpperCase() : '';
			const isVideoMessage = ['VIDEO', 'MOVIE'].includes(type);
			const isImageMessage = ['IMAGE', 'PHOTO'].includes(type);
			const isMediaMessage = isImageMessage || isVideoMessage;
			const text = isMediaMessage ? '' : textColumn ? displayValue(row[textColumn]) : '';
			const messageId = messageIdColumn ? String(row[messageIdColumn] ?? index) : String(index);
			const media = isVideoMessage
				? findMedia(videoColumn ? row[videoColumn] : null, messageId, 'video')
				: isImageMessage
					? findMedia(mediaColumn ? row[mediaColumn] : null, messageId, 'image') ??
						findMedia(textColumn ? row[textColumn] : null, messageId, 'image')
					: mediaColumn
						? findMedia(row[mediaColumn], messageId)
						: undefined;
			const poster = isVideoMessage
				? findMedia(textColumn ? row[textColumn] : null, messageId, 'thumbnail')
				: undefined;
			const rawDuration = videoDurationColumn ? Number(row[videoDurationColumn]) : 0;
			return {
				id: messageId,
				text,
				mine: isOwnMessage(sender),
				time: parsedDate ? formatTime(parsedDate) : '',
				date: parsedDate ? formatDate(parsedDate, 'long') : '',
				viewerDate: parsedDate ? formatDate(parsedDate) : '',
				isMedia: isMediaMessage || Boolean(media || poster),
				media,
				poster,
				isVideo: isVideoMessage,
				videoDurationSeconds: rawDuration > 0 ? rawDuration : undefined,
				sortTime: parsedDate?.getTime() ?? index,
				order: index
			};
		});
		if (timeColumn) normalized.sort((a, b) => a.sortTime - b.sortTime || a.order - b.order);
		return normalized as ChatMessage[];
	});

	let visibleMessages = $derived(mappedRows.slice(Math.max(0, mappedRows.length - visibleCount)));
	let mediaGallery = $derived(mappedRows.filter((message) => message.isMedia).slice().reverse());
	let newestMedia = $derived(mediaGallery);
	let recentMedia = $derived(newestMedia.slice(0, 4));
	let viewerIndex = $derived(mediaGallery.findIndex((message) => message.id === viewerMessageId));
	let viewerNumberFromNewest = $derived(viewerIndex + 1);
	let viewerMessage = $derived(viewerIndex >= 0 ? mediaGallery[viewerIndex] : null);
	let viewerPreviousMessage = $derived(viewerIndex > 0 ? mediaGallery[viewerIndex - 1] : undefined);
	let viewerNextMessage = $derived(
		viewerIndex >= 0 && viewerIndex < mediaGallery.length - 1 ? mediaGallery[viewerIndex + 1] : undefined
	);
	let viewerVideoFile = $derived(
		viewerMessage?.media?.category === 'video' ? viewerMessage.media : undefined
	);
	let viewerImage = $derived(
		viewerMessage?.poster ?? (viewerMessage?.media?.category !== 'video' ? viewerMessage?.media : undefined)
	);
	let viewerDisplayDuration = $derived(
		viewerDuration || viewerMessage?.videoDurationSeconds || 0
	);
	let viewerProgress = $derived(
		viewerDisplayDuration > 0
			? Math.min(100, Math.max(0, (viewerCurrentTime / viewerDisplayDuration) * 100))
			: 0
	);
	let senderValues = $derived.by(() => {
		if (!senderColumn) return [];
		return [...new Set(rows.map((row) => String(row[senderColumn] ?? '')).filter(Boolean))].slice(0, 30);
	});
	let roomValues = $derived.by(() => {
		if (!roomColumn) return [];
		return [...new Set(rows.map((row) => String(row[roomColumn] ?? '')).filter(Boolean))];
	});
	let selectedRoomInfo = $derived(roomInfo[selectedRoom]);
	let displayDayCount = $derived(selectedRoomInfo?.dayCount ?? 595);
	let selectedRoomAvatar = $derived.by(() => {
		const talentUserId = selectedRoomInfo?.talentUserId;
		if (!talentUserId) return undefined;
		const filename = `${talentUserId}.jpeg`.toLocaleLowerCase();
		return mediaFiles.find(
			(item) => item.category === 'image' && item.file.name.toLocaleLowerCase() === filename
		);
	});
	let mediaCounts = $derived({
		image: mediaFiles.filter((item) => item.category === 'image').length,
		video: mediaFiles.filter((item) => item.category === 'video').length,
		thumbnail: mediaFiles.filter((item) => item.category === 'thumbnail').length
	});

	function quoteIdentifier(value: string) {
		return `"${value.replaceAll('"', '""')}"`;
	}

	function normalizeName(value: string) {
		return value.toLocaleLowerCase().replaceAll(/[\s_-]/g, '');
	}

	function guessColumn(names: string[], aliases: string[]) {
		for (const alias of aliases) {
			const match = names.find((name) => normalizeName(name) === normalizeName(alias));
			if (match) return match;
		}
		return '';
	}

	function displayValue(value: SqlValue | undefined) {
		if (value == null) return '';
		if (value instanceof Uint8Array) return '';
		return String(value);
	}

	function parseDate(value: SqlValue | undefined) {
		if (value == null || value instanceof Uint8Array || value === '') return null;
		if (typeof value === 'number' || (typeof value === 'string' && /^\d{10,13}$/.test(value))) {
			const numberValue = Number(value);
			const milliseconds = numberValue < 100_000_000_000 ? numberValue * 1000 : numberValue;
			const result = new Date(milliseconds);
			return Number.isNaN(result.getTime()) ? null : result;
		}
		const result = new Date(String(value).replace(' ', 'T'));
		return Number.isNaN(result.getTime()) ? null : result;
	}

	function normalizedMediaPath(value: SqlValue | undefined) {
		if (value == null || value instanceof Uint8Array) return '';
		let path = String(value).trim().split(/[?#]/, 1)[0].replaceAll('\\', '/').toLocaleLowerCase();
		try {
			path = decodeURIComponent(path);
		} catch {
			// Keep the original path when its percent-encoding is malformed.
		}
		return path;
	}

	function mediaBasename(value: SqlValue | undefined) {
		return normalizedMediaPath(value).split('/').pop() ?? '';
	}

	function formatTime(date: Date) {
		return new Intl.DateTimeFormat('ja-JP', { hour: '2-digit', minute: '2-digit', hour12: false }).format(date);
	}

	function formatDuration(seconds: number) {
		const totalSeconds = Math.max(0, Math.floor(seconds));
		return `${Math.floor(totalSeconds / 60)}:${String(totalSeconds % 60).padStart(2, '0')}`;
	}

	function formatPlaybackTime(seconds: number) {
		const totalSeconds = Math.max(0, Math.floor(seconds));
		const minutes = Math.floor(totalSeconds / 60);
		const remainder = totalSeconds % 60;
		if (minutes >= 60) {
			return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}:${String(remainder).padStart(2, '0')}`;
		}
		return `${String(minutes).padStart(2, '0')}:${String(remainder).padStart(2, '0')}`;
	}

	function formatDate(date: Date, weekday?: 'long' | 'short') {
		return new Intl.DateTimeFormat('ja-JP', {
			year: 'numeric',
			month: 'long',
			day: 'numeric',
			...(weekday ? { weekday } : {})
		}).format(date);
	}

	function isOwnMessage(sender: string) {
		if (!senderColumn || !sender) return false;
		const current = normalizeName(sender);
		if (ownValue !== '__auto__') return normalizeName(ownValue) === current;
		return ['me', 'mine', 'self', 'you', 'user', 'true', '1', '自分', '自分側'].includes(current);
	}

	function findMedia(value: SqlValue | undefined, messageId?: string, category?: MediaCategory) {
		const normalized = normalizedMediaPath(value);
		const basename = normalized.split('/').pop() ?? '';
		const preferred = (matches: LocalMedia[]) => {
			const filtered = category
				? matches.filter((item) => item.category === category)
				: matches;
			return filtered.length === 1 ? filtered[0] : undefined;
		};

		if (basename) {
			const pathMatches = mediaFiles.filter((item) => {
				const path = item.path.replaceAll('\\', '/').toLocaleLowerCase();
				return path === normalized || path.endsWith(`/${normalized}`);
			});
			const exactPath = preferred(pathMatches);
			if (exactPath) return exactPath;

			if (!repeatedReferenceBasenames.has(basename)) {
				const basenameMatches = mediaFiles.filter(
					(item) => item.file.name.toLocaleLowerCase() === basename
				);
				const exactName = preferred(basenameMatches);
				if (exactName) return exactName;
			}
		}

		if (!messageId) return undefined;
		const id = messageId.toLocaleLowerCase();
		const idMatches = mediaFiles.filter((item) => {
			const stem = item.file.name.replace(/\.[^.]+$/, '').toLocaleLowerCase();
			return (
				stem === id ||
				[
					`${id}_image`,
					`${id}-image`,
					`${id}_video`,
					`${id}-video`,
					`${id}_thumb`,
					`${id}-thumb`,
					`${id}_thumbnail`,
					`${id}-thumbnail`
				].includes(stem)
			);
		});
		return preferred(idMatches);
	}

	function inferTableScore(name: string, names: string[]) {
		const normalizedName = normalizeName(name);
		let score = normalizedName.includes('message') || normalizedName.includes('chat') ? 4 : 0;
		if (guessColumn(names, fieldAliases.text)) score += 3;
		if (guessColumn(names, fieldAliases.time)) score += 3;
		if (guessColumn(names, fieldAliases.sender)) score += 3;
		if (guessColumn(names, fieldAliases.media)) score += 2;
		if (guessColumn(names, fieldAliases.room)) score += 2;
		if (guessColumn(names, fieldAliases.type)) score += 2;
		if (names.some((name) => ['chat_message_id', 'message_id'].includes(normalizeName(name)))) score += 5;
		return score;
	}

	function updateRoom(value: string) {
		selectedRoom = value;
		conversationTitle = roomInfo[value]?.title ?? 'チャット';
		visibleCount = 100;
		void scrollToLatest();
	}

	function navigateBack() {
		if (appScreen === 'album') {
			appScreen = 'profile';
		} else if (appScreen === 'profile') {
			appScreen = 'chat';
		} else {
			settingsOpen = !settingsOpen;
		}
	}

	function openProfile() {
		settingsOpen = false;
		appScreen = 'profile';
	}

	function chooseTable(name: string) {
		if (!database) return;
		try {
			const table = tables.find((item) => item.name === name);
			if (!table) throw new Error('選択したテーブルが見つかりません。');
			const result = database.exec(`SELECT * FROM ${quoteIdentifier(name)}`);
			tableName = name;
			columns = table.columns;
			rows = result.length
				? result[0].values.map((values) =>
						Object.fromEntries(result[0].columns.map((column, index) => [column, values[index]]))
					)
				: [];
			textColumn = guessColumn(columns, fieldAliases.text);
			timeColumn = guessColumn(columns, fieldAliases.time);
			senderColumn = guessColumn(columns, fieldAliases.sender);
			mediaColumn = guessColumn(columns, fieldAliases.media);
			roomColumn = guessColumn(columns, fieldAliases.room);
			typeColumn = guessColumn(columns, fieldAliases.type);
			videoColumn = guessColumn(columns, ['video_url']);
			messageIdColumn = guessColumn(columns, ['chat_message_id', 'message_id']);
			videoDurationColumn = guessColumn(columns, ['video_duration_seconds']);
			ownValue = senderColumn === 'is_chat_room_owner_message' ? '0' : '__auto__';
			selectedRoom = roomColumn
				? [...new Set(rows.map((row) => String(row[roomColumn] ?? '')).filter(Boolean))][0] ?? ''
				: '';
			conversationTitle = roomInfo[selectedRoom]?.title ?? 'チャット';
			visibleCount = 100;
			errorMessage = '';
			reclassifyMedia();
			void scrollToLatest();
		} catch (error) {
			errorMessage = error instanceof Error ? error.message : 'テーブルを読み込めませんでした。';
		}
	}

	async function loadDatabase(event: Event) {
		const file = (event.currentTarget as HTMLInputElement).files?.[0];
		if (!file) return;
		isLoading = true;
		errorMessage = '';
		dbFile = file;
		try {
			database?.close();
			const SQL = await initSqlJs({ locateFile: () => sqlWasmUrl });
			database = new SQL.Database(new Uint8Array(await file.arrayBuffer()));
			const result = database.exec(
				"SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
			);
			const availableTables = (result[0]?.values ?? []).map(([name]) => {
				const tableNameValue = String(name);
				const info = database!.exec(`PRAGMA table_info(${quoteIdentifier(tableNameValue)})`);
				const names = info[0]?.values.map((column) => String(column[1])) ?? [];
				const countResult = database!.exec(`SELECT COUNT(*) FROM ${quoteIdentifier(tableNameValue)}`);
				return {
					name: tableNameValue,
					columns: names,
					score: inferTableScore(tableNameValue, names),
					rowCount: Number(countResult[0]?.values[0]?.[0] ?? 0)
				};
			});
			if (!availableTables.length) throw new Error('SQLite内にテーブルが見つかりません。');
			tables = availableTables.sort(
				(a, b) => b.score - a.score || b.rowCount - a.rowCount || a.name.localeCompare(b.name)
			);
			const roomTable = availableTables.find((table) => table.name === 'chatRoomListItem');
			if (roomTable) {
				const roomRows = database.exec(`SELECT * FROM ${quoteIdentifier(roomTable.name)}`);
				const idColumn = guessColumn(roomTable.columns, ['chat_room_id']);
				const nameColumn = guessColumn(roomTable.columns, ['talent_display_name', 'display_name']);
				const dayColumn = guessColumn(roomTable.columns, ['day_count']);
				const talentIdColumn = guessColumn(roomTable.columns, ['talent_user_id']);
				const profileColumn = guessColumn(roomTable.columns, ['talent_profile_image_url']);
				roomInfo = Object.fromEntries(
					(roomRows[0]?.values ?? []).map((values) => {
						const record = Object.fromEntries(
							roomRows[0].columns.map((column, index) => [column, values[index]])
						);
						const id = String(record[idColumn] ?? '');
						return [
							id,
							{
								title: String(record[nameColumn] ?? 'チャット'),
								dayCount: dayColumn ? Number(record[dayColumn] ?? 0) : undefined,
								talentUserId: talentIdColumn ? String(record[talentIdColumn] ?? '') : undefined,
								profileImage: profileColumn ? String(record[profileColumn] ?? '') : undefined
							}
						];
					})
				);
			}
			chooseTable(tables[0].name);
			settingsOpen = tables[0].score < 6;
		} catch (error) {
			database?.close();
			database = null;
			tables = [];
			rows = [];
			dbFile = null;
			roomInfo = {};
			errorMessage =
				error instanceof Error
					? `SQLiteを読み込めませんでした: ${error.message}`
					: 'SQLiteを読み込めませんでした。';
		} finally {
			isLoading = false;
		}
	}

	function mediaCategory(file: File, path: string): MediaCategory {
		const normalizedPath = path.replaceAll('\\', '/').toLocaleLowerCase();
		const pathParts = normalizedPath.split('/');
		const extension = file.name.split('.').pop()?.toLocaleLowerCase() ?? '';
		const isVideo = file.type.startsWith('video/') || ['mp4', 'mov', 'webm', 'm4v', 'avi', 'mkv'].includes(extension);
		if (isVideo) return 'video';
		if (pathParts.some((part) => /^(video|videos|movie|movies|動画)$/.test(part))) return 'video';

		if (messageIdColumn && typeColumn) {
			const stem = file.name.replace(/\.[^.]+$/, '').toLocaleLowerCase();
			const relatedRow = rows.find((row) => {
				const messageId = String(row[messageIdColumn] ?? '').toLocaleLowerCase();
				return (
					stem === messageId ||
					[`${messageId}_thumb`, `${messageId}-thumb`, `${messageId}_thumbnail`, `${messageId}-thumbnail`].includes(stem)
				);
			});
			const messageType = relatedRow ? String(relatedRow[typeColumn] ?? '').toLocaleUpperCase() : '';
			if (messageType === 'VIDEO' || messageType === 'MOVIE') return 'thumbnail';
			if (messageType === 'IMAGE' || messageType === 'PHOTO') return 'image';
		}

		if (pathParts.some((part) => /thumb|thumbnail|サムネ/.test(part))) return 'thumbnail';
		if (pathParts.some((part) => /^(image|images|img|photo|photos|picture|pictures|画像|写真)$/.test(part))) {
			return 'image';
		}
		if (extension === 'jpg' || extension === 'jpeg') {
			return extension === 'jpg' ? 'thumbnail' : 'image';
		}
		return 'image';
	}

	function reclassifyMedia() {
		mediaFiles = mediaFiles.map((item) => ({
			...item,
			category: mediaCategory(item.file, item.path)
		}));
	}

	function loadMedia(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		const files = [...(input.files ?? [])];
		for (const item of mediaFiles) URL.revokeObjectURL(item.url);
		mediaRootName = files[0]?.webkitRelativePath.split('/')[0] ?? '';
		mediaFiles = files.map((file) => {
			const path = file.webkitRelativePath || file.name;
			return {
				file,
				url: URL.createObjectURL(file),
				path,
				category: mediaCategory(file, path)
			};
		});
		input.value = '';
	}

	async function scrollToLatest() {
		await tick();
		if (chatBody) chatBody.scrollTop = chatBody.scrollHeight;
	}

	function loadOlderMessages() {
		if (!chatBody || visibleCount >= mappedRows.length) return;
		const previousHeight = chatBody.scrollHeight;
		const previousTop = chatBody.scrollTop;
		visibleCount = Math.min(mappedRows.length, visibleCount + 100);
		void tick().then(() => {
			if (!chatBody) return;
			chatBody.scrollTop = chatBody.scrollHeight - previousHeight + previousTop;
		});
	}

	function handleScroll() {
		if (!chatBody) return;
		showScrollToLatest = chatBody.scrollHeight - chatBody.clientHeight - chatBody.scrollTop > 320;
		if (chatBody.scrollTop < 50) loadOlderMessages();
	}

	function jumpToLatest() {
		if (!chatBody) return;
		const startTop = chatBody.scrollTop;
		const duration = 200;
		const startTime = performance.now();
		const animateScroll = (time: number) => {
			if (!chatBody) return;
			const progress = Math.min((time - startTime) / duration, 1);
			const easedProgress = 1 - (1 - progress) ** 3;
			const targetTop = chatBody.scrollHeight - chatBody.clientHeight;
			chatBody.scrollTop = startTop + (targetTop - startTop) * easedProgress;
			if (progress < 1) requestAnimationFrame(animateScroll);
		};
		requestAnimationFrame(animateScroll);
	}

	async function openMediaViewer(message: ChatMessage) {
		const wasOpen = viewerOpen;
		clearControlsHideTimer();
		viewerVideo?.pause();
		viewerMessageId = message.id;
		viewerCurrentTime = 0;
		viewerDuration = message.videoDurationSeconds ?? 0;
		viewerPlaying = false;
		viewerPlaybackMode = false;
		viewerControlsVisible = false;
		viewerChromeVisible = true;
		playbackRate = 1;
		videoError = '';
		galleryTransitionTargetId = '';
		gallerySlideDirection = 0;
		galleryTransitionActive = false;
		viewerOpen = wasOpen;
		await tick();
		if (viewerVideo) {
			viewerVideo.currentTime = 0;
			viewerVideo.playbackRate = playbackRate;
		}
		if (!wasOpen) requestAnimationFrame(() => (viewerOpen = true));
	}

	function closeMediaViewer() {
		clearControlsHideTimer();
		viewerVideo?.pause();
		viewerPlaying = false;
		viewerPlaybackMode = false;
		viewerControlsVisible = false;
		viewerOpen = false;
		galleryTransitionTargetId = '';
		gallerySlideDirection = 0;
		galleryTransitionActive = false;
	}

	function finishViewerClose(event: TransitionEvent) {
		if (event.target !== event.currentTarget || viewerOpen) return;
		clearControlsHideTimer();
		viewerMessageId = '';
		viewerVideo = undefined;
		videoError = '';
	}

	function clearControlsHideTimer() {
		if (controlsHideTimer) clearTimeout(controlsHideTimer);
		controlsHideTimer = undefined;
	}

	function scheduleControlsHide() {
		clearControlsHideTimer();
		if (!viewerPlaying || !viewerPlaybackMode) return;
		controlsHideTimer = setTimeout(() => {
			viewerControlsVisible = false;
			controlsHideTimer = undefined;
		}, 3200);
	}

	function showPlaybackControls() {
		viewerControlsVisible = true;
		scheduleControlsHide();
	}

	function hidePlaybackControls() {
		clearControlsHideTimer();
		viewerControlsVisible = false;
	}

	async function startVideoPlayback() {
		if (!viewerVideo) return;
		clearControlsHideTimer();
		videoError = '';
		viewerPlaybackMode = true;
		viewerControlsVisible = false;
		try {
			await viewerVideo.play();
		} catch (error) {
			viewerPlaybackMode = false;
			videoError = error instanceof Error ? error.message : '動画を再生できませんでした。';
		}
	}

	async function toggleViewerPlayback() {
		if (!viewerVideo) return;
		if (viewerVideo.paused) {
			videoError = '';
			viewerControlsVisible = true;
			try {
				await viewerVideo.play();
				scheduleControlsHide();
			} catch (error) {
				videoError = error instanceof Error ? error.message : '動画を再生できませんでした。';
			}
		} else {
			clearControlsHideTimer();
			viewerControlsVisible = true;
			viewerVideo.pause();
		}
	}

	function returnToVideoPoster() {
		clearControlsHideTimer();
		viewerPlaybackMode = false;
		viewerControlsVisible = false;
		viewerChromeVisible = true;
		viewerPlaying = false;
		viewerCurrentTime = 0;
		videoError = '';
		if (viewerVideo) {
			viewerVideo.pause();
			viewerVideo.currentTime = 0;
			viewerVideo.load();
			viewerVideo.playbackRate = playbackRate;
		}
	}

	function handleViewerStageClick(event: MouseEvent) {
		if (suppressStageClick) {
			suppressStageClick = false;
			return;
		}
		if (galleryTransitionTargetId) return;
		if (viewerPlaybackMode && viewerVideo) {
			const target = event.target;
			if (target instanceof Element && target.closest('.video-controls-ui, .playback-close, .viewer-edge')) return;
			if (viewerControlsVisible) hidePlaybackControls();
			else showPlaybackControls();
			return;
		}
		viewerChromeVisible = !viewerChromeVisible;
	}

	function openAlbumFromViewer(event: MouseEvent) {
		event.stopPropagation();
		appScreen = 'album';
		closeMediaViewer();
	}

	function handleViewerPointerDown(event: PointerEvent) {
		if (galleryTransitionTargetId) {
			pointerStart = undefined;
			return;
		}
		if (event.target instanceof Element && event.target.closest('button, input')) {
			pointerStart = undefined;
			return;
		}
		pointerStart = { x: event.clientX, y: event.clientY };
	}

	function handleViewerPointerUp(event: PointerEvent) {
		if (!pointerStart || galleryTransitionTargetId) return;
		const deltaX = event.clientX - pointerStart.x;
		const deltaY = event.clientY - pointerStart.y;
		pointerStart = undefined;
		if (Math.abs(deltaX) < 60 || Math.abs(deltaX) < Math.abs(deltaY) * 1.25) return;
		suppressStageClick = true;
		setTimeout(() => (suppressStageClick = false), 300);
		navigateMediaGallery(deltaX > 0 ? 1 : -1);
	}

	function handleViewerPointerCancel() {
		pointerStart = undefined;
	}

	function seekViewerVideo(offset: number) {
		if (!viewerVideo) return;
		viewerVideo.currentTime = Math.max(
			0,
			Math.min(viewerVideo.duration || viewerDisplayDuration, viewerVideo.currentTime + offset)
		);
	}

	function updateViewerTime(event: Event) {
		const target = event.currentTarget as HTMLInputElement;
		if (viewerVideo) viewerVideo.currentTime = Number(target.value);
	}

	async function navigateMediaGallery(direction: -1 | 1) {
		if (mediaGallery.length < 2 || galleryTransitionTargetId) return;
		const nextIndex = viewerIndex + direction;
		if (nextIndex < 0 || nextIndex >= mediaGallery.length) return;
		const nextMessage = mediaGallery[nextIndex];
		clearControlsHideTimer();
		viewerVideo?.pause();
		if (viewerVideo) viewerVideo.currentTime = 0;
		viewerPlaying = false;
		viewerPlaybackMode = false;
		viewerControlsVisible = false;
		viewerCurrentTime = 0;
		viewerDuration = nextMessage.videoDurationSeconds ?? 0;
		videoError = '';
		gallerySlideDirection = direction;
		galleryTransitionActive = false;
		galleryTransitionTargetId = nextMessage.id;
		await tick();
		requestAnimationFrame(() => {
			if (galleryTransitionTargetId === nextMessage.id) galleryTransitionActive = true;
		});
	}

	async function finishGalleryTransition(event: TransitionEvent) {
		if (
			event.target !== event.currentTarget ||
			event.propertyName !== 'transform' ||
			!galleryTransitionTargetId
		) return;
		const nextMessage = mediaGallery.find((message) => message.id === galleryTransitionTargetId);
		if (!nextMessage) {
			galleryTransitionTargetId = '';
			gallerySlideDirection = 0;
			galleryTransitionActive = false;
			return;
		}
		viewerMessageId = nextMessage.id;
		viewerCurrentTime = 0;
		viewerDuration = nextMessage.videoDurationSeconds ?? 0;
		galleryTransitionTargetId = '';
		gallerySlideDirection = 0;
		galleryTransitionActive = false;
		await tick();
		if (viewerVideo) {
			viewerVideo.currentTime = 0;
			viewerVideo.playbackRate = playbackRate;
		}
	}

	function cyclePlaybackRate() {
		playbackRate = playbackRate === 1 ? 1.5 : playbackRate === 1.5 ? 2 : 1;
		if (viewerVideo) viewerVideo.playbackRate = playbackRate;
	}

	function handleViewerKeydown(event: KeyboardEvent) {
		if (!viewerOpen) return;
		if (event.key === 'Escape') closeMediaViewer();
		if (event.key === 'ArrowLeft') navigateMediaGallery(-1);
		if (event.key === 'ArrowRight') navigateMediaGallery(1);
	}

	onDestroy(() => {
		clearControlsHideTimer();
		database?.close();
		for (const item of mediaFiles) URL.revokeObjectURL(item.url);
	});
</script>

<svelte:head>
	<title>Replive Archive</title>
	<meta
		name="description"
		content="ローカルのチャットアーカイブをブラウザー内で閲覧するためのビューアー"
	/>
</svelte:head>

<svelte:window onkeydown={handleViewerKeydown} />

<main class="app-shell">
	<header class="chat-header">
		<button class="icon-button back-button" aria-label="戻る" onclick={navigateBack}>
			<img class="back-icon" src={chevronLeftIcon} alt="" />
		</button>
		<div class="chat-title">{appScreen === 'album' ? 'アルバム' : conversationTitle}</div>
		{#if appScreen === 'chat'}
			<div class="header-actions">
				<button class="icon-button" aria-label="データ設定" onclick={() => (settingsOpen = !settingsOpen)}>
					<img class="bell-icon" src={bellIcon} alt="" />
				</button>
				<button class="icon-button calendar-button" aria-label="日付で移動" onclick={() => chatBody?.scrollTo({ top: 0, behavior: 'smooth' })}>
					<img class="calendar-icon" src={calendarIcon} alt="" />
				</button>
				<button class="icon-button" aria-label="メニュー" onclick={openProfile}>
					<img class="menu-icon" src={menuIcon} alt="" />
				</button>
			</div>
		{/if}
	</header>

	{#if appScreen === 'chat'}
		<div class="day-badge">Day {displayDayCount} <img class="heart-icon" src={heartIcon} alt="♥" /></div>
	{/if}

	{#if settingsOpen && appScreen === 'chat'}
		<section class="settings-panel" aria-label="アーカイブの読み込み設定">
			<div class="settings-heading">
				<div>
					<h1>アーカイブを読み込む</h1>
					<p>親フォルダーを選ぶと、配下の子フォルダーも再帰的に読み込みます。ファイルはブラウザー内だけで処理されます。</p>
				</div>
				<button class="close-button" aria-label="閉じる" onclick={() => (settingsOpen = false)}>
					<img class="close-icon inverted-icon" src={crossIcon} alt="" />
				</button>
			</div>

			<div class="file-pickers">
				<label class="file-picker">
					<img src={databaseIcon} alt="データベース" />
					<span><strong>SQLiteデータベース</strong><small>{dbFile?.name ?? '.sqlite / .db ファイルを選択'}</small></span>
					<input type="file" accept=".sqlite,.sqlite3,.db,application/vnd.sqlite3" onchange={loadDatabase} />
				</label>
				<label class="file-picker">
					<img src={folderIcon} alt="フォルダー" />
					<span>
						<strong>メディア親フォルダー</strong>
						<small>
							{mediaRootName
								? `${mediaRootName} — 画像 ${mediaCounts.image} / 動画 ${mediaCounts.video} / サムネイル ${mediaCounts.thumbnail} 件`
								: '画像・動画・サムネイルの親フォルダーを選択（任意）'}
						</small>
					</span>
					<input type="file" accept="image/*,video/*" webkitdirectory multiple onchange={loadMedia} />
				</label>
			</div>

			{#if tables.length}
				<div class="mapping-grid">
					<label class="field-control">
						<span>メッセージテーブル</span>
						<select value={tableName} onchange={(event) => chooseTable(event.currentTarget.value)}>
							{#each tables as table}
								<option value={table.name}>{table.name}</option>
							{/each}
						</select>
					</label>
					<label class="field-control">
						<span>本文の列</span>
						<select bind:value={textColumn}>
							<option value="">なし</option>
							{#each columns as column}<option value={column}>{column}</option>{/each}
						</select>
					</label>
					<label class="field-control">
						<span>日時の列</span>
						<select bind:value={timeColumn}>
							<option value="">なし</option>
							{#each columns as column}<option value={column}>{column}</option>{/each}
						</select>
					</label>
					<label class="field-control">
						<span>送信者の列</span>
						<select bind:value={senderColumn}>
							<option value="">なし（すべて相手側）</option>
							{#each columns as column}<option value={column}>{column}</option>{/each}
						</select>
					</label>
					{#if senderColumn}
						<label class="field-control">
							<span>自分側を表す値</span>
							<select bind:value={ownValue}>
								<option value="__auto__">自動判定</option>
								{#each senderValues as value}<option value={value}>{value}</option>{/each}
							</select>
						</label>
					{/if}
					{#if roomColumn && roomValues.length > 1}
						<label class="field-control">
							<span>チャットルーム</span>
							<select value={selectedRoom} onchange={(event) => updateRoom(event.currentTarget.value)}>
								{#each roomValues as value}
									<option value={value}>{roomInfo[value]?.title ?? value}</option>
								{/each}
							</select>
						</label>
					{/if}
					<label class="field-control">
						<span>添付ファイル名の列</span>
						<select bind:value={mediaColumn}>
							<option value="">なし</option>
							{#each columns as column}<option value={column}>{column}</option>{/each}
						</select>
					</label>
					<label class="field-control">
						<span>メッセージ種別の列</span>
						<select bind:value={typeColumn}>
							<option value="">なし</option>
							{#each columns as column}<option value={column}>{column}</option>{/each}
						</select>
					</label>
					<label class="field-control">
						<span>画面タイトル</span>
						<input bind:value={conversationTitle} maxlength="40" />
					</label>
					<p class="mapping-note">列の自動判定が合わない場合は、ここで読み替えできます。</p>
				</div>
			{/if}

			{#if errorMessage}<p class="error-message" role="alert">{errorMessage}</p>{/if}
			{#if isLoading}<p class="loading-message">データベースを読み込み中…</p>{/if}
			{#if dbFile && !errorMessage && !isLoading}
				<p class="privacy-note">読み込み済み: {rows.length.toLocaleString()} 件のメッセージ。データは端末から外部へ送信されません。</p>
			{/if}
		</section>
	{/if}

	{#if appScreen === 'profile'}
		<section class="profile-page" aria-label="プロフィールとメディア">
			<div class="profile-section">
				<button class="profile-section-heading" onclick={() => (appScreen = 'album')}>
					<img class="profile-page-icon" src={windowIcon} alt="" />
					<strong>アルバム</strong>
					<span class="section-chevron" aria-hidden="true"></span>
				</button>
				<div class="recent-media-strip">
					{#each recentMedia as message (message.id)}
						<button
							class="recent-media-tile"
							aria-label={`${message.isVideo ? '動画' : '画像'}を開く ${message.viewerDate}`}
							onclick={() => openMediaViewer(message)}
						>
							{#if message.poster}
								<img src={message.poster.url} alt="" loading="lazy" />
							{:else if message.media?.category === 'video'}
								<!-- svelte-ignore a11y_media_has_caption -->
								<video src={message.media.url} preload="metadata" playsinline muted></video>
							{:else if message.media}
								<img src={message.media.url} alt="" loading="lazy" />
							{:else}
								<span class="media-placeholder" aria-hidden="true"></span>
							{/if}
							{#if message.isVideo}
								{#if message.videoDurationSeconds}
									<span class="preview-duration">{formatDuration(message.videoDurationSeconds)}</span>
								{/if}
							{/if}
						</button>
					{/each}
				</div>
			</div>
			<div class="profile-section card-box-row">
				<div class="profile-section-heading">
					<img class="profile-page-icon" src={cardBoxIcon} alt="" />
					<strong>カードボックス</strong>
					<span class="section-chevron" aria-hidden="true"></span>
				</div>
			</div>
		</section>
	{:else if appScreen === 'album'}
		<section class="album-page" aria-label="アルバム">
			<div class="album-grid">
				{#each newestMedia as message (message.id)}
					<button
						class={`album-tile${!message.media && !message.poster ? ' media-missing' : ''}`}
						aria-label={`${message.isVideo ? '動画' : '画像'}を開く ${message.viewerDate}`}
						onclick={() => openMediaViewer(message)}
					>
						{#if message.poster}
							<img src={message.poster.url} alt="" loading="lazy" />
						{:else if message.media?.category === 'video'}
							<!-- svelte-ignore a11y_media_has_caption -->
							<video src={message.media.url} preload="metadata" playsinline muted></video>
						{:else if message.media}
							<img src={message.media.url} alt="" loading="lazy" />
						{/if}
						{#if message.isVideo && message.videoDurationSeconds}
							<span class="preview-duration">{formatDuration(message.videoDurationSeconds)}</span>
						{/if}
					</button>
				{/each}
			</div>
		</section>
	{:else}
	<section class="messages" bind:this={chatBody} onscroll={handleScroll} aria-label="チャット履歴">
		{#if mappedRows.length}
			{#each visibleMessages as message, index (message.id)}
				{#if message.date && (index === 0 || visibleMessages[index - 1]?.date !== message.date)}
					<div class="date-divider"><span>{message.date}</span></div>
				{/if}
				<article class={`message-row${message.mine ? ' mine' : ''}`}>
					{#if !message.mine}
						{#if selectedRoomAvatar}
							<img class="avatar avatar-photo" src={selectedRoomAvatar.url} alt="" loading="lazy" />
						{:else}
							<img class="avatar avatar-photo" src={defaultAvatar} aria-hidden="true" alt="" />
						{/if}
					{/if}
					<div class={`message-content${message.media || message.poster ? ' media-content' : ''}`}>
						{#if !message.mine}
							<div class="sender-name">{conversationTitle}</div>
						{/if}
						{#if message.media || message.poster}
							<div class="bubble media-bubble">
								<button
								class={`media-preview${message.isVideo ? ' video-preview' : ''}`}
									aria-label={message.isVideo ? '動画を開く' : '画像を拡大'}
									onclick={() => openMediaViewer(message)}
								>
									{#if message.poster}
										<img src={message.poster.url} class="preview-thumbnail" alt="動画のサムネイル" loading="lazy" />
									{:else if message.media?.category === 'video'}
										<!-- svelte-ignore a11y_media_has_caption -->
										<video src={message.media.url} preload="metadata" playsinline aria-label="動画のプレビュー"></video>
									{:else if message.media}
										<img src={message.media.url} alt="チャットに添付された画像" loading="lazy" />
									{/if}
									{#if message.isVideo}
										<img class="preview-play" src={playButton} alt="" aria-hidden="true" />
										{#if message.videoDurationSeconds}
											<span class="preview-duration">{formatDuration(message.videoDurationSeconds)}</span>
										{/if}
									{/if}
								</button>
							</div>
						{/if}
						{#if message.text}<div class={`bubble${message.media || message.poster ? ' caption-bubble' : ''}`}><p>{message.text}</p></div>{/if}
					</div>
					<div class="message-meta">
						{#if message.mine}<span class="read-status">既読</span>{/if}
						{#if message.time}<time>{message.time}</time>{/if}
					</div>
				</article>
			{/each}
		{:else}
			<div class="empty-state">
				<div class="empty-icon">
					<img src="{inventoryIcon}" alt="" />
				</div>
				<h1>チャットアーカイブを表示</h1>
				<p>SQLiteファイルと、画像・動画が入ったフォルダーを選択してください。選んだデータはブラウザー内だけで読み込みます。</p>
				<button class="primary-button" onclick={() => (settingsOpen = true)}>アーカイブを選択</button>
			</div>
		{/if}
	</section>

	{#if showScrollToLatest}
		<button class="scroll-to-latest" aria-label="一番下へ移動" onclick={jumpToLatest}>
			<img src={arrowDownButton} alt="" />
		</button>
	{/if}

	<footer class="composer">
		<input type="text" placeholder="メッセージを入力..." disabled aria-label="閲覧専用のためメッセージ送信不可" />
	</footer>
	{/if}

	{#if viewerMessage}
		<div
			class={`media-viewer${viewerOpen ? ' visible' : ''}`}
			role="dialog"
			aria-modal="true"
			aria-label="メディアビューアー"
			aria-hidden={!viewerOpen}
			tabindex="-1"
			ontransitionend={finishViewerClose}
		>
			<header class={`viewer-header${viewerPlaybackMode ? ' playback-started' : ''}${!viewerChromeVisible ? ' chrome-hidden' : ''}`}>
				<button class="viewer-close" aria-label="閉じる" onclick={closeMediaViewer}>
					<img class="close-icon" src={crossIcon} alt="" />
				</button>
				<div class="viewer-title">
					<strong>{conversationTitle}</strong>
					<span>{viewerMessage.viewerDate}{viewerMessage.time ? ` ${viewerMessage.time}` : ''}</span>
				</div>
			</header>
			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<!-- svelte-ignore a11y_click_events_have_key_events -->
			<div
				class="viewer-stage"
				onclick={handleViewerStageClick}
				onpointerdown={handleViewerPointerDown}
				onpointerup={handleViewerPointerUp}
				onpointercancel={handleViewerPointerCancel}
			>
				<div
					class={`viewer-track${galleryTransitionActive ? ' transition-active' : ''}${gallerySlideDirection > 0 ? ' slide-next' : gallerySlideDirection < 0 ? ' slide-previous' : ''}`}
					ontransitionend={finishGalleryTransition}
				>
					<div class="gallery-slide">
						{#if viewerPreviousMessage?.poster}
							<img class="gallery-preview-media" src={viewerPreviousMessage.poster.url} alt="" />
						{:else if viewerPreviousMessage?.media?.category === 'video'}
							<video
								class="gallery-preview-media"
								src={viewerPreviousMessage.media.url}
								preload="metadata"
								playsinline
								muted
								aria-hidden="true"
							></video>
						{:else if viewerPreviousMessage?.media}
							<img class="gallery-preview-media" src={viewerPreviousMessage.media.url} alt="" />
						{/if}
					</div>
					<div class={`gallery-slide gallery-current${viewerVideoFile && viewerPlaybackMode ? ' video-slide' : ''}`}>
				{#if viewerVideoFile}
					<!-- svelte-ignore a11y_media_has_caption -->
					<video
						bind:this={viewerVideo}
						class={`viewer-video${viewerControlsVisible || (!viewerPlaybackMode && viewerChromeVisible) ? ' controls-visible' : ''}`}
						src={viewerVideoFile.url}
						poster={viewerImage?.url}
						preload="metadata"
						playsinline
						aria-label="チャット動画"
						onplay={() => {
							viewerPlaying = true;
							if (viewerControlsVisible) scheduleControlsHide();
						}}
						onpause={() => {
							viewerPlaying = false;
							clearControlsHideTimer();
							if (viewerPlaybackMode) viewerControlsVisible = true;
						}}
						ontimeupdate={(event) => (viewerCurrentTime = event.currentTarget.currentTime)}
						onloadedmetadata={(event) => {
							if (Number.isFinite(event.currentTarget.duration)) {
								viewerDuration = event.currentTarget.duration;
							}
						}}
						onended={() => {
							viewerPlaying = false;
							clearControlsHideTimer();
							viewerControlsVisible = true;
						}}
					></video>
					{#if !viewerPlaybackMode}
						<button
							class={`viewer-play${viewerChromeVisible ? '' : ' chrome-hidden'}`}
							aria-label="動画を再生"
							onclick={(event) => {
								event.stopPropagation();
								void startVideoPlayback();
							}}
						>
							<img class="play-icon" src={playButton} alt="" aria-hidden="true" />
						</button>
						<span class={`preview-duration${viewerChromeVisible ? '' : ' chrome-hidden'}`}>{formatDuration(viewerMessage.videoDurationSeconds ? viewerMessage.videoDurationSeconds : 0)}</span>
					{/if}
					{#if viewerPlaybackMode}
						<div class={`video-controls-overlay${viewerControlsVisible ? ' controls-visible' : ''}`}>
							<button
								class="playback-close"
								aria-label="サムネイルに戻る"
								onclick={returnToVideoPoster}
							>
								<img class="close-icon" src={crossIcon} alt="" />
							</button>
							<div class="viewer-control-row video-controls-ui">
								<button aria-label="前のメディア" disabled={viewerIndex <= 0} onclick={() => navigateMediaGallery(-1)}>
									<img class="control-icon" src={skipPreviousIcon} alt="" aria-hidden="true" />
								</button>
								<button aria-label="5秒戻る" onclick={() => seekViewerVideo(-5)}>
									<img class="control-icon" src={rewindIcon} alt="" aria-hidden="true" /><small>5</small>
								</button>
								<button class="pause-button" aria-label={viewerPlaying ? '一時停止' : '再生'} onclick={toggleViewerPlayback}>
									{#if viewerPlaying}
										<img class="control-icon" src={pauseCircleIcon} alt="" aria-hidden="true" />
									{:else}
										<img class="control-icon" src={playCircleIcon} alt="" aria-hidden="true" />
									{/if}
								</button>
								<button aria-label="15秒進む" onclick={() => seekViewerVideo(15)}>
									<img class="control-icon rewind-forward" src={rewindIcon} alt="" aria-hidden="true" /><small>15</small>
								</button>
								<button aria-label="次のメディア" disabled={viewerIndex >= mediaGallery.length - 1} onclick={() => navigateMediaGallery(1)}>
									<img class="control-icon" src={skipNextIcon} alt="" aria-hidden="true" />
								</button>
							</div>
							<div class="viewer-timeline video-controls-ui">
								<input
									type="range"
									min="0"
									max={viewerDisplayDuration || 1}
									step="0.1"
									value={viewerCurrentTime}
									style={`--progress: ${viewerProgress}%`}
									aria-label="動画の再生位置"
									oninput={updateViewerTime}
								/>
								<div class="viewer-timeline-info">
									<span>{formatPlaybackTime(viewerCurrentTime)}</span>
									<span aria-hidden="true">·</span>
									<span>{formatPlaybackTime(viewerDisplayDuration)}</span>
									<button class="speed-button" aria-label={`再生速度 ${playbackRate}倍。クリックで変更`} onclick={cyclePlaybackRate}>
										<svg viewBox="0 0 24 24" aria-hidden="true">
											<path d="M12 2.8 14 4l2.4-.2 1.1 2.2 2.2 1.1-.2 2.4 1.2 2-1.2 2 .2 2.4-2.2 1.1-1.1 2.2L14 19l-2 1.2L10 19l-2.4.2-1.1-2.2-2.2-1.1.2-2.4-1.2-2 1.2-2-.2-2.4 2.2-1.1 1.1-2.2L10 4z" />
											<circle cx="12" cy="11.8" r="3" />
										</svg>
									</button>
								</div>
							</div>
						</div>
					{/if}
					{#if videoError}<p class="video-error" role="alert">{videoError}</p>{/if}
				{:else if viewerImage}
					<img class="viewer-image" src={viewerImage.url} alt="チャットに添付された画像" />
					{#if viewerMessage.isVideo}
						<p class="missing-video">動画ファイルが読み込まれていません</p>
					{/if}
				{/if}
					</div>
					<div class="gallery-slide">
						{#if viewerNextMessage?.poster}
							<img class="gallery-preview-media" src={viewerNextMessage.poster.url} alt="" />
						{:else if viewerNextMessage?.media?.category === 'video'}
							<video
								class="gallery-preview-media"
								src={viewerNextMessage.media.url}
								preload="metadata"
								playsinline
								muted
								aria-hidden="true"
							></video>
						{:else if viewerNextMessage?.media}
							<img class="gallery-preview-media" src={viewerNextMessage.media.url} alt="" />
						{/if}
					</div>
				</div>
				{#if mediaGallery.length > 1 && !viewerPlaybackMode}
					<button
						class={`gallery-count${viewerChromeVisible ? '' : ' chrome-hidden'}`}
						aria-label="メディア一覧を開く"
						onclick={openAlbumFromViewer}
					>
						<img class="album-icon inverted-icon" src={windowIcon} alt="" aria-hidden="true" /> {viewerNumberFromNewest} / {mediaGallery.length}
					</button>
				{/if}
				{#if mediaGallery.length > 1}
					<button class="viewer-edge viewer-edge-previous" aria-label="前のメディア" disabled={!viewerPreviousMessage || Boolean(galleryTransitionTargetId)} onclick={(event) => { event.stopPropagation(); void navigateMediaGallery(-1); }}></button>
					<button class="viewer-edge viewer-edge-next" aria-label="次のメディア" disabled={!viewerNextMessage || Boolean(galleryTransitionTargetId)} onclick={(event) => { event.stopPropagation(); void navigateMediaGallery(1); }}></button>
				{/if}
			</div>
		</div>
	{/if}
</main>

<style>
	:global(*) { box-sizing: border-box; scrollbar-width: none; }
	:global(*::-webkit-scrollbar) { display: none; }
	:global(html), :global(body) { margin: 0; width: 100%; height: 100%; overflow: hidden; background: #e8e8e8; font-family: Arial, "Noto Sans JP", sans-serif; color: #141414; }
	:global(button), :global(input), :global(select) { font: inherit; }
	.app-shell { position: relative; display: flex; flex-direction: column; width: min(100%, 760px); height: 100dvh; margin: 0 auto; background: #f0f0f0; box-shadow: 0 0 18px #00000012; overflow: hidden; }
	.chat-header { z-index: 3; position: relative; flex: 0 0 48px; display: flex; align-items: center; justify-content: space-between; padding: 0 12px; background: #fff; }
	.icon-button { display: grid; width: 38px; height: 42px; place-items: center; border: 0; padding: 0; background: transparent; color: #222; cursor: pointer; }
	.icon-button svg { width: 23px; height: 23px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
	.icon-button .bell-icon { filter: brightness(0); }
	.back-button { justify-items: start; width: 44px; }
	.back-button svg { width: 25px; height: 25px; }
	.chat-title { position: absolute; left: 50%; max-width: 45%; overflow: hidden; transform: translateX(-50%); text-overflow: ellipsis; white-space: nowrap; font-size: 14px; font-weight: 700; }
	.header-actions { display: flex; margin-left: auto; gap: 0px; }
	.day-badge { z-index: 2; position: absolute; top: 54px; right: 10px; display: flex; align-items: center; gap: 4px; padding: 0px 8px 0px 12px; border-radius: 22px; background: #fff; box-shadow: 0 3px 14px #00000012; color: #ed3b2b; font-size: 14px; font-style: italic; font-weight: 700; }
	.day-badge span { font-size: 26px; line-height: 22px; font-style: normal; }
	.messages { flex: 1 1 auto; overflow-y: auto; overscroll-behavior: contain; padding: 0 10px 8px; scrollbar-width: none; scrollbar-color: #c4c4c4 transparent; }
	.scroll-to-latest { z-index: 2; position: absolute; right: 8px; bottom: 72px; width: 2rem; height: 2rem; padding: 0; border: 0; background: transparent; cursor: pointer; }
	.scroll-to-latest img { display: block; width: 100%; height: 100%; }
	.message-row { display: flex; align-items: flex-end; gap: 7px; margin: 12px 0; }
	.message-row.mine { justify-content: flex-end; }
	.avatar { flex: 0 0 30px; width: 30px; height: 30px; display: grid; place-items: center; align-self: flex-start; margin-top: 0; border-radius: 50%; }
	.avatar-photo { object-fit: cover; }
	.message-content { min-width: 0; max-width: min(82%, 555px); }
	.message-content.media-content { width: min(430px, 60vw); max-width: min(430px, 60vw); }
	.sender-name { margin: 0 0 7px 2px; font-size: 12px; font-weight: 700; }
	.bubble { padding: 8px 12px; border-radius: 0 12px 12px 12px; background: #fff; font-size: 12px; line-height: 1.5; overflow-wrap: anywhere; white-space: pre-wrap; }
	.bubble p { margin: 0; }
	.mine .bubble { border-radius: 12px 12px 0 12px; background: #4b00f6; color: #fff; }
	.media-bubble { width: fit-content; max-width: 100%; padding: 0; overflow: hidden; background: transparent; }
	.media-preview { position: relative; display: block; width: 100%; padding: 0; overflow: hidden; border: 0; border-radius: 0 12px 12px 12px; background: #111; cursor: pointer; font-size: 0; line-height: 0; }
	.media-preview img, .media-preview video { display: block; width: 100%; height: auto; object-fit: cover; }
	.media-preview.video-preview::after { z-index: 1; position: absolute; inset: 0; background: #0003; content: ""; pointer-events: none; }
	img.preview-play { width: 9%; height: auto; position: absolute; top: 50%; left: 50%; transform: translate(-43%, -75%); }
	.preview-duration { position: absolute; top: calc(50% + 22px); left: calc(50% + 2px); color: white; font-size: 9px; transform: translateX(-50%); }
	.media-preview.video-preview .preview-play, .media-preview.video-preview .preview-duration { z-index: 2; }
	.media-preview.video-preview .preview-duration { padding: 0; border-radius: 0; background: transparent; }
	.media-preview.video-preview .preview-thumbnail { filter: brightness(0.8); }
	.mine .media-bubble { background: transparent; }
	.caption-bubble { margin-top: 4px; padding: 10px 13px; border-radius: 14px; background: #fff; color: #111; }
	.mine .caption-bubble { background: #4b00f6; color: white; }
	.message-meta { display: flex; flex: 0 0 auto; flex-direction: column; align-items: flex-start; gap: 2px; padding-bottom: 2px; color: #a5a5a5; font-size: 11px; }
	.mine .message-meta { order: -1; align-items: flex-end; }
	.read-status { font-size: 9px; }
	time { font-size: 9px; padding: 2px 0;}
	.date-divider { display: flex; justify-content: center; margin: 18px -10px; padding: 10px; border-top: 1px solid #e3e3e3; color: #aaa; font-size: 9px; }
	.date-divider span { margin-top: -1px; }
	.composer { z-index: 2; flex: 0 0 62px; display: flex; align-items: center; padding: 8px 15px; background: #fff; }
	.composer input { width: 100%; height: 43px; padding: 0 17px; border: 0; border-radius: 26px; outline: 0; background: #f0f0f0; color: #999; font-size: 14px; }
	.composer input::placeholder { color: #bdbdbd; }
	.profile-page, .album-page { min-height: 0; flex: 1; overflow-y: auto; background: #fff; }
	.profile-page { padding-top: 0px; }
	.profile-page-icon { width: auto; height: auto; }
	.profile-section { margin-bottom: 12px; }
	.profile-section-heading { display: flex; width: 100%; height: 45px; align-items: center; gap: 4px; padding: 0 24px; border: 0; background: transparent; color: #191919; text-align: left; }
	button.profile-section-heading { cursor: pointer; }
	.profile-section-heading svg { width: 22px; height: 22px; flex: 0 0 22px; fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; }
	.profile-section-heading strong { font-size: 12px; font-weight: 600; }
	.section-chevron { margin-left: auto; mask-image: url('#lib/assets/replive_icon/svg/ic_chevron_right.svg'); background-color: #aaa;    display: inline-block;
		width: 14px; height: 14px;
		mask-repeat: no-repeat;
		mask-position: center;
		mask-size: contain; }
	.recent-media-strip { display: flex; height: auto; margin: 4px 22px 0; overflow: hidden; border-radius: 9px; background: #ededed; }
	.recent-media-tile { position: relative; min-width: 0; height: auto; aspect-ratio: 1; flex: 1; padding: 0; overflow: hidden; border: 0; border-right: 1px solid #fff; background: #ededed; cursor: pointer; }
	.recent-media-tile:last-child { border-right: 0; }
	.recent-media-tile img, .recent-media-tile video { display: block; width: 100%; height: 100%; object-fit: cover; }
	.recent-media-tile .preview-duration { top: auto; right: 2px; bottom: 2px; left: auto; transform: none; background-color: #33333333; padding: 2px 6px; border-radius: 12px; }
	.media-placeholder { position: absolute; inset: 0; background: #ededed; }
	.card-box-row { margin-top: 12px; }
	.album-page { overscroll-behavior: contain; }
	.album-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 1px; align-content: start; }
	.album-tile { position: relative; display: block; width: 100%; aspect-ratio: 1; padding: 0; overflow: hidden; border: 0; background: #ededed; cursor: pointer; }
	.album-tile img, .album-tile video { display: block; width: 100%; height: 100%; object-fit: cover; }
	.album-tile.media-missing { background: #ededed; }
	.album-tile .preview-duration { top: auto; left: 7px; bottom: 7px; right: auto; transform: none; background-color: #33333333; padding: 2px 6px; border-radius: 12px; }
	.album-icon { width: auto; height: 1.2rem; }
	.inverted-icon { filter: invert(1); }
	.settings-panel { z-index: 5; position: absolute; top: 60px; right: 12px; left: 12px; max-height: calc(100dvh - 130px); overflow-y: auto; padding: 19px; border: 1px solid #e6e6e6; border-radius: 17px; background: #fff; box-shadow: 0 12px 40px #00000025; }
	.settings-heading { display: flex; justify-content: space-between; gap: 16px; }
	.settings-heading h1 { margin: 0 0 5px; font-size: 18px; }
	.settings-heading p, .mapping-note, .privacy-note { margin: 0; color: #777; font-size: 12px; line-height: 1.5; }
	.close-button { width: 32px; height: 32px; border: 0; background: none; font-size: 22px; cursor: pointer; display: flex; justify-content: center; align-items: center; }
	.file-pickers { display: grid; gap: 9px; margin: 16px 0; }
	.file-picker { position: relative; display: flex; align-items: center; gap: 12px; min-height: 58px; padding: 10px 13px; border: 1px solid #e7e7e7; border-radius: 11px; cursor: pointer; }
	.file-picker:hover { background: #fafafa; }
	.file-picker input { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0, 0, 0, 0); }
	.picker-icon { display: grid; width: 35px; height: 35px; place-items: center; border-radius: 9px; background: #f2edff; color: #4b00f6; font-size: 21px; }
	.file-picker strong, .file-picker small { display: block; }
	.file-picker strong { margin-bottom: 3px; font-size: 13px; }
	.file-picker small { max-width: min(65vw, 440px); overflow: hidden; color: #888; font-size: 11px; text-overflow: ellipsis; white-space: nowrap; }
	.mapping-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; margin-top: 14px; padding-top: 15px; border-top: 1px solid #eee; }
	.field-control { display: grid; gap: 5px; color: #666; font-size: 11px; }
	.field-control select, .field-control input { width: 100%; min-width: 0; height: 36px; padding: 0 9px; border: 1px solid #dedede; border-radius: 7px; background: white; color: #222; font-size: 12px; }
	.mapping-note { grid-column: 1 / -1; }
	.error-message { margin: 13px 0 0; color: #c62929; font-size: 12px; }
	.loading-message, .privacy-note { margin: 13px 0 0; }
	.empty-state { display: flex; min-height: 100%; flex-direction: column; align-items: center; justify-content: center; padding: 24px; text-align: center; }
	.empty-icon { display: grid; width: 76px; height: 76px; place-items: center; margin-bottom: 18px; border-radius: 50%; background: #e7e0ff; color: #4b00f6; font-size: 48px; }
	.empty-state h1 { margin: 0 0 8px; font-size: 19px; }
	.empty-state p { max-width: 370px; margin: 0 0 20px; color: #777; font-size: 13px; line-height: 1.7; }
	.primary-button { padding: 11px 20px; border: 0; border-radius: 22px; background: #4b00f6; color: white; font-weight: 700; cursor: pointer; }
	.media-viewer { z-index: 10; position: absolute; inset: 0; display: flex; flex-direction: column; overflow: hidden; background: #000; color: #fff; transform: translateX(100%); transition: transform 280ms ease; pointer-events: none; }
	.media-viewer.visible { transform: translateX(0); pointer-events: auto; }
	.viewer-header { z-index: 2; position: absolute; top: 0; right: 0; left: 0; display: flex; height: 60px; align-items: center; justify-content: center; padding: 8px 56px; background: #0006; transition: opacity 350ms ease, transform 350ms ease; }
	.viewer-header.playback-started { opacity: 0; transform: translateY(-100%); pointer-events: none; }
	.viewer-header.chrome-hidden:not(.playback-started) { opacity: 0; pointer-events: none; }
	.viewer-close { position: absolute; top: 12px; left: 12px; display: grid; width: 36px; height: 36px; place-items: center; border: 0; background: transparent; color: #fff; font-size: 32px; font-weight: 300; cursor: pointer; }
	.viewer-title { display: grid; gap: 3px; justify-items: center; text-align: center; text-shadow: 0 1px 4px #0008; }
	.viewer-title strong { font-size: 10px; font-weight: 500; }
	.viewer-title span { font-size: 8px; }
	.viewer-stage { position: relative; min-height: 0; flex: 1; overflow: hidden; touch-action: pan-y; }
	.viewer-track { z-index: 0; position: absolute; inset: 0 auto 0 0; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); width: 300%; height: 100%; transform: translateX(-33.333333%); }
	.viewer-track.transition-active { transition: transform 420ms cubic-bezier(.22, .61, .36, 1); }
	.viewer-track.slide-next.transition-active { transform: translateX(-66.666667%); }
	.viewer-track.slide-previous.transition-active { transform: translateX(0); }
	.gallery-slide { position: relative; display: grid; min-width: 0; min-height: 0; place-items: center; overflow: hidden; background: #000; }
	.gallery-current.video-slide { display: flex; place-content: center; }
	.gallery-slide > video, .viewer-image, .gallery-preview-media { display: block; width: 100%; height: 100%; object-fit: contain; background: #000; }
	.gallery-current > video.viewer-video { width: auto; height: auto; max-width: 100%; max-height: 100%; object-fit: contain; object-position: center; transition: filter 420ms ease; }
	.gallery-current > video.viewer-video.controls-visible { filter: brightness(.8); }
	.gallery-preview-media { pointer-events: none; }
	.viewer-play { z-index: 1; position: absolute; top: 50%; left: 50%; display: grid; width: 28px; background: none; border: none; place-items: center; padding: 0; cursor: pointer; transform: translate(-50%, -75%); }
	.viewer-play.chrome-hidden { opacity: 0; pointer-events: none; }
	.viewer-play, .viewer-stage .preview-duration { transition: opacity 350ms ease; }
	.viewer-stage .preview-duration.chrome-hidden { opacity: 0; pointer-events: none; }
	.viewer-play span { margin-left: 6px; }
	.play-icon { object-fit: contain; width: 100%; height: 100%; }
	.video-controls-overlay { z-index: 2; position: absolute; inset: 0; background: #0000; opacity: 0; pointer-events: none; transition: opacity 420ms ease, background-color 420ms ease; }
	.video-controls-overlay.controls-visible { background: #0006; opacity: 1; pointer-events: auto; }
	.playback-close { position: absolute; top: 12px; left: 12px; display: grid; width: 36px; height: 36px; place-items: center; border: 0; background: transparent; color: #fff; font-size: 32px; font-weight: 300; cursor: pointer; }
	.viewer-control-row { z-index: 1; position: absolute; top: 50%; left: 50%; display: flex; align-items: center; gap: clamp(10px, 2vw, 28px); transform: translate(-50%, -50%); }
	.viewer-control-row button { position: relative; display: grid; width: 42px; height: 48px; place-items: center; padding: 0; border: 0; background: transparent; color: #fff; cursor: pointer; }
	.viewer-control-row button:disabled { opacity: .35; cursor: default; }
	.viewer-control-row .control-icon { width: 40px; height: 40px; object-fit: contain; }
	.viewer-control-row .pause-button { width: 48px; height: 48px; background: transparent; }
	.viewer-control-row .pause-button .control-icon { width: 48px; height: 48px; }
	.viewer-control-row .rewind-forward { transform: scaleX(-1); }
	.viewer-control-row small { position: absolute; top: 21px; font-size: 8px; }
	.viewer-timeline { z-index: 1; position: absolute; right: 12px; bottom: 16px; left: 12px; display: grid; gap: 8px; font-size: 12px; }
	.viewer-timeline input[type="range"] { width: 100%; height: 16px; margin: 0; padding: 0; appearance: none; background: transparent; cursor: pointer; }
	.viewer-timeline input[type="range"]::-webkit-slider-runnable-track { height: 2px; background: linear-gradient(to right, #fff 0%, #fff var(--progress), #ffffff80 var(--progress), #ffffff80 100%); }
	.viewer-timeline input[type="range"]::-webkit-slider-thumb { width: 10px; height: 10px; margin-top: -4px; appearance: none; border: 0; border-radius: 50%; background: #fff; }
	.viewer-timeline input[type="range"]::-moz-range-track { height: 2px; background: linear-gradient(to right, #fff 0%, #fff var(--progress), #ffffff80 var(--progress), #ffffff80 100%); }
	.viewer-timeline input[type="range"]::-moz-range-thumb { width: 10px; height: 10px; border: 0; border-radius: 50%; background: #fff; }
	.viewer-timeline-info { display: flex; min-height: 32px; align-items: center; gap: 6px; padding: 0 2px; }
	.viewer-edge { z-index: 1; position: absolute; top: 74px; bottom: 66px; width: clamp(56px, 14vw, 84px); padding: 0; border: 0; background: transparent; }
	.viewer-edge-previous { left: 0; }
	.viewer-edge-next { right: 0; }
	.speed-button { display: grid; width: 32px; height: 32px; place-items: center; margin-left: auto; padding: 0; border: 0; background: transparent; color: #fff; cursor: pointer; }
	.speed-button svg { width: 22px; height: 22px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
	.video-error, .missing-video { position: absolute; right: 12px; bottom: 64px; left: 12px; margin: 0; color: #fff; font-size: 13px; text-align: center; text-shadow: 0 1px 4px #000; }
	.gallery-count { z-index: 2; position: absolute; right: 16px; bottom: 40px; display: flex; align-items: center; gap: 6px; padding: 7px 14px; border: 0; border-radius: 20px; background: #0008; color: inherit; font: inherit; font-size: 12px; cursor: pointer; transition: opacity 350ms ease, transform 350ms ease; }
	.gallery-count.chrome-hidden { opacity: 0; pointer-events: none; }
	@media (min-width: 760px) {
		.app-shell { border-right: 1px solid #e3e3e3; border-left: 1px solid #e3e3e3; }
	}
	@media (max-width: 480px) {
		.chat-header { padding: 0 7px; }
		.header-actions { gap: 0; }
		.icon-button { width: 34px; }
		.message-content { max-width: 78%; }
		.mapping-grid { grid-template-columns: 1fr; }
		.mapping-note { grid-column: auto; }
		.settings-panel { right: 8px; left: 8px; padding: 15px; }
		.day-badge { top: 54px; }
		.viewer-control-row { gap: 10px; }
		.viewer-control-row button { width: 36px; }
		.viewer-control-row .pause-button { width: 44px; }
	}
	@media (max-width: 360px) {
		.viewer-edge { width: 42px; }
	}
</style>
