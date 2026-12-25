package cn.forest.selfdiscipline;
import org.junit.Test;
import static org.junit.Assert.*;
import java.time.*;
import java.util.*;
public class ReminderPlannerTest {
    private ReminderPlanner.Definition plan() {ReminderPlanner.Definition d = new ReminderPlanner.Definition(); d.id="schedule:morning"; d.title="按时起床"; d.goalId="g"; d.startDate="2026-12-24"; d.endDate="2027-03-31"; d.startTime="08:00"; d.repeatMode="weekly"; d.weekdays.addAll(Arrays.asList(1,2,3,4,5)); return d;}
    private long at(String date, String time) {return ZonedDateTime.of(LocalDate.parse(date),LocalTime.parse(time),ReminderPlanner.ZONE).toInstant().toEpochMilli();}
    @Test public void repeatsAcrossMonthsAndIncludesDeadline() {ReminderPlanner.Definition d=plan();assertTrue(d.valid());assertTrue(d.occurs(LocalDate.parse("2027-03-31")));assertFalse(d.occurs(LocalDate.parse("2027-04-01")));assertFalse(d.occurs(LocalDate.parse("2026-12-26")));}
    @Test public void fallbackWaitsAndExpiredEventsAreNotReplayed() {List<ReminderPlanner.Definition> defs=List.of(plan());long now=at("2026-12-24","08:00");assertEquals(1,ReminderPlanner.due(defs,now,false).size());assertEquals(0,ReminderPlanner.due(defs,now,true).size());assertEquals(1,ReminderPlanner.due(defs,now+10000,true).size());assertEquals(0,ReminderPlanner.due(defs,now+180000,false).size());assertEquals("schedule:morning|2026-12-24|08:00",ReminderPlanner.due(defs,now,false).get(0).id);}
    @Test public void completionAndDedupSelectNextWeekday() {ReminderPlanner.Definition d=plan();long now=at("2026-12-25","08:00");String id="schedule:morning|2026-12-25|08:00";assertEquals(at("2026-12-28","08:00")+10000,ReminderPlanner.nextAlarm(List.of(d),now,Set.of(id)));d.excludedDates.add("2026-12-25");assertTrue(ReminderPlanner.due(List.of(d),now,false).isEmpty());}
    @Test public void midnightChecksPreviousBeijingDate() {ReminderPlanner.Definition d=plan();d.startTime="23:59";assertEquals("2026-12-24",ReminderPlanner.due(List.of(d),at("2026-12-25","00:00"),true).get(0).date);}
    @Test public void invalidDefinitionDoesNotSchedule() {ReminderPlanner.Definition d=plan();d.startTime="25:00";assertFalse(d.valid());assertEquals(0,ReminderPlanner.nextAlarm(List.of(d),at("2026-12-24","08:00"),Set.of()));}
}
