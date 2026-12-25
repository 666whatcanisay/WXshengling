package cn.forest.selfdiscipline;

import java.time.*;
import java.util.*;

/** No Android dependencies: the server and phone use identical event IDs and Beijing time. */
public final class ReminderPlanner {
    public static final ZoneId ZONE = ZoneId.of("Asia/Shanghai");
    public static final long EXPIRY_MS = 180_000L;
    public static final long FALLBACK_DELAY_MS = 10_000L;
    public static final class Definition {
        public String id, title, goalId, startDate, endDate, startTime, repeatMode;
        public Set<Integer> weekdays = new HashSet<>();
        public Set<String> excludedDates = new HashSet<>();
        public boolean valid() {
            try {
                return id != null && id.matches("^(schedule|task):[\\w:.-]{1,128}$") && title != null && !title.trim().isEmpty() && title.length() <= 200 &&
                    goalId != null && goalId.length() <= 128 && startTime.matches("^([01]\\d|2[0-3]):[0-5]\\d$") &&
                    !LocalDate.parse(endDate).isBefore(LocalDate.parse(startDate)) &&
                    ("once".equals(repeatMode) || "weekly".equals(repeatMode) && !weekdays.isEmpty()) &&
                    weekdays.stream().allMatch(day -> day >= 1 && day <= 7) && excludedDates.stream().allMatch(day -> {try {LocalDate.parse(day);return true;}catch(Exception e){return false;}});
            } catch (Exception e) { return false; }
        }
        public boolean occurs(LocalDate date) {
            String text = date.toString();
            return valid() && text.compareTo(startDate) >= 0 && text.compareTo(endDate) <= 0 && !excludedDates.contains(text) &&
                ("once".equals(repeatMode) ? text.equals(startDate) : weekdays.contains(date.getDayOfWeek().getValue()));
        }
    }
    public static final class Event {
        public final String id, definitionId, title, body, goalId, date;
        public final long at;
        Event(Definition definition, LocalDate date) {
            this.date = date.toString(); definitionId = definition.id; title = definition.title; goalId = definition.goalId;
            id = definition.id + "|" + this.date + "|" + definition.startTime;
            at = ZonedDateTime.of(date, LocalTime.parse(definition.startTime), ZONE).toInstant().toEpochMilli();
            body = title.contains("起床") || title.contains("早起") ? "是时候起床了，开始新的一天吧。" : "你安排的「" + title + "」到时间了。";
        }
    }
    public static List<Event> due(List<Definition> definitions, long now, boolean fallback) {
        Set<LocalDate> dates = new HashSet<>();
        dates.add(Instant.ofEpochMilli(now).atZone(ZONE).toLocalDate());
        dates.add(Instant.ofEpochMilli(now - EXPIRY_MS).atZone(ZONE).toLocalDate());
        List<Event> events = new ArrayList<>();
        for (Definition definition : definitions) for (LocalDate date : dates) if (definition.occurs(date)) {
            Event event = new Event(definition, date);
            if (event.at + (fallback ? FALLBACK_DELAY_MS : 0) <= now && now < event.at + EXPIRY_MS) events.add(event);
        }
        events.sort(Comparator.comparingLong(event -> event.at)); return events;
    }
    public static long nextAlarm(List<Definition> definitions, long now, Set<String> seen) {
        LocalDate today = Instant.ofEpochMilli(now).atZone(ZONE).toLocalDate(); long next = Long.MAX_VALUE;
        for (Definition definition : definitions) {
            if (!definition.valid()) continue;
            LocalDate start = LocalDate.parse(definition.startDate), base = start.isAfter(today.minusDays(1)) ? start : today.minusDays(1);
            for (int offset = 0; offset <= 9; offset++) {
                LocalDate date = base.plusDays(offset); if (!definition.occurs(date)) continue;
                Event event = new Event(definition, date); if (seen.contains(event.id) || now >= event.at + EXPIRY_MS) continue;
                next = Math.min(next, Math.max(now + 500, event.at + FALLBACK_DELAY_MS)); break;
            }
        }
        return next == Long.MAX_VALUE ? 0 : next;
    }
    private ReminderPlanner() {}
}
