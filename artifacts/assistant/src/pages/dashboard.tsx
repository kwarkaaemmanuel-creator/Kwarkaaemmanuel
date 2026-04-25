import { 
  useGetDashboardSummary, 
  useGetDailyBriefing,
  useUpdateTask
} from "@workspace/api-client-react";
import { getGetDashboardSummaryQueryKey } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { FullPageLoader, ErrorState } from "@/components/states";
import { formatCurrency, formatRelativeDate } from "@/lib/format";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Calendar, CalendarClock, CheckSquare, MessageSquare, Wallet, Sun, Moon, Sunset } from "lucide-react";
import { Link } from "wouter";
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip } from "recharts";
import { format, isToday } from "date-fns";

export default function Dashboard() {
  const { data: summary, isLoading: isLoadingSummary, error: summaryError } = useGetDashboardSummary();
  const { data: briefingRes, isLoading: isLoadingBriefing } = useGetDailyBriefing();
  
  const queryClient = useQueryClient();
  const updateTask = useUpdateTask({
    mutation: {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getGetDashboardSummaryQueryKey() });
      }
    }
  });

  if (isLoadingSummary) return <FullPageLoader />;
  if (summaryError) return <ErrorState error={summaryError as Error} />;
  if (!summary) return null;

  const hour = new Date().getHours();
  let greeting = "Good morning";
  let GreetingIcon = Sun;
  if (hour >= 12 && hour < 17) {
    greeting = "Good afternoon";
    GreetingIcon = Sun;
  } else if (hour >= 17 && hour < 21) {
    greeting = "Good evening";
    GreetingIcon = Sunset;
  } else if (hour >= 21 || hour < 5) {
    greeting = "Good evening";
    GreetingIcon = Moon;
  }

  const COLORS = ['hsl(var(--chart-1))', 'hsl(var(--chart-2))', 'hsl(var(--chart-3))', 'hsl(var(--chart-4))', 'hsl(var(--chart-5))'];

  return (
    <div className="flex-1 overflow-y-auto p-6 md:p-10 scroll-smooth">
      <div className="max-w-5xl mx-auto space-y-10 animate-in fade-in slide-in-from-bottom-4 duration-700">
        
        {/* Header & Briefing */}
        <section className="space-y-6">
          <div className="flex items-center gap-3 text-muted-foreground mb-2">
            <GreetingIcon className="h-5 w-5" />
            <span className="font-medium tracking-wide uppercase text-sm">{format(new Date(), "EEEE, MMMM d")}</span>
          </div>
          <h1 className="text-4xl md:text-5xl font-serif font-semibold tracking-tight">{greeting}.</h1>
          
          {briefingRes?.briefing && (
            <div className="prose prose-p:text-muted-foreground prose-p:leading-relaxed max-w-3xl text-lg mt-6">
              {briefingRes.briefing.split('\n\n').map((para, i) => (
                <p key={i}>{para}</p>
              ))}
            </div>
          )}
        </section>

        {/* Metrics Overview */}
        <section className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <Card className="bg-card hover:bg-accent/50 transition-colors">
            <CardContent className="p-6">
              <div className="flex flex-col gap-2">
                <Calendar className="h-5 w-5 text-muted-foreground mb-2" />
                <span className="text-3xl font-serif">{summary.upcomingEvents}</span>
                <span className="text-sm font-medium text-muted-foreground">Upcoming events</span>
              </div>
            </CardContent>
          </Card>
          
          <Card className="bg-card hover:bg-accent/50 transition-colors">
            <CardContent className="p-6">
              <div className="flex flex-col gap-2">
                <CheckSquare className="h-5 w-5 text-muted-foreground mb-2" />
                <span className="text-3xl font-serif">{summary.tasksDueToday}</span>
                <span className="text-sm font-medium text-muted-foreground">Tasks due today</span>
              </div>
            </CardContent>
          </Card>

          <Card className="bg-card hover:bg-accent/50 transition-colors">
            <CardContent className="p-6">
              <div className="flex flex-col gap-2">
                <MessageSquare className="h-5 w-5 text-muted-foreground mb-2" />
                <span className="text-3xl font-serif">{summary.unreadMessages}</span>
                <span className="text-sm font-medium text-muted-foreground">Unread messages</span>
              </div>
            </CardContent>
          </Card>

          <Card className="bg-card hover:bg-accent/50 transition-colors">
            <CardContent className="p-6">
              <div className="flex flex-col gap-2">
                <Wallet className="h-5 w-5 text-muted-foreground mb-2" />
                <span className="text-3xl font-serif">{formatCurrency(summary.monthNet)}</span>
                <span className="text-sm font-medium text-muted-foreground">Net this month</span>
              </div>
            </CardContent>
          </Card>
        </section>

        {summary.earningsThisWeek > 0 && (
          <Link
            href="/stocks"
            className="block"
            data-testid="dashboard-earnings-callout"
          >
            <Card className="bg-amber-50 border-amber-200 hover:bg-amber-100/70 transition-colors cursor-pointer">
              <CardContent className="p-5 flex items-center gap-4">
                <div className="shrink-0 h-10 w-10 rounded-full bg-amber-100 border border-amber-200 flex items-center justify-center text-amber-800">
                  <CalendarClock className="h-5 w-5" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="font-medium text-amber-900">
                    {summary.earningsThisWeek === 1
                      ? "1 watchlist company reports earnings this week"
                      : `${summary.earningsThisWeek} watchlist companies report earnings this week`}
                  </div>
                  <div className="text-sm text-amber-800/80 mt-0.5">
                    Open Stocks to see who's reporting and when.
                  </div>
                </div>
              </CardContent>
            </Card>
          </Link>
        )}

        <div className="grid md:grid-cols-3 gap-6">
          {/* Main Column */}
          <div className="md:col-span-2 space-y-6">
            
            {/* Next Event */}
            {summary.nextEvent && (
              <Card className="bg-primary text-primary-foreground shadow-md border-primary-border overflow-hidden relative">
                <div className="absolute top-0 right-0 w-32 h-32 bg-white/10 rounded-full blur-3xl -mr-10 -mt-10" />
                <CardHeader className="pb-2 relative z-10">
                  <CardTitle className="text-sm font-medium text-primary-foreground/80 uppercase tracking-wider">Up Next</CardTitle>
                </CardHeader>
                <CardContent className="relative z-10">
                  <h3 className="text-2xl font-serif mb-1">{summary.nextEvent.title}</h3>
                  <div className="flex items-center gap-4 text-primary-foreground/90 text-sm mt-4">
                    <div className="flex items-center gap-1.5">
                      <Calendar className="h-4 w-4" />
                      <span>{formatRelativeDate(summary.nextEvent.startsAt)}</span>
                    </div>
                    {summary.nextEvent.location && (
                      <div className="flex items-center gap-1.5">
                        <span className="w-1 h-1 rounded-full bg-primary-foreground/50" />
                        <span>{summary.nextEvent.location}</span>
                      </div>
                    )}
                  </div>
                </CardContent>
              </Card>
            )}

            {/* Today's Tasks */}
            <Card>
              <CardHeader>
                <CardTitle className="font-serif">Focus for Today</CardTitle>
              </CardHeader>
              <CardContent className="px-0 pb-0">
                {summary.tasksDueToday === 0 ? (
                  <div className="p-8 text-center text-muted-foreground">
                    <p>No tasks due today. Enjoy the calm.</p>
                  </div>
                ) : (
                  <div className="divide-y divide-border/50">
                    {/* Note: the dashboard summary doesn't actually include the tasks list natively based on type DashboardSummary, 
                        Wait, type says tasksDueToday is a number. 
                        Let's fetch tasks that are open and due today via useListTasks if needed. 
                        Wait, the prompt says "list of today's tasks". 
                        I should fetch the tasks separately here. */}
                    <TaskListWidget />
                  </div>
                )}
              </CardContent>
            </Card>

          </div>

          {/* Sidebar Column */}
          <div className="space-y-6">
            {/* Spending Chart */}
            <Card>
              <CardHeader>
                <CardTitle className="font-serif text-lg">Top Spending</CardTitle>
              </CardHeader>
              <CardContent>
                {summary.topCategories.length > 0 ? (
                  <div className="h-48">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={summary.topCategories}
                          cx="50%"
                          cy="50%"
                          innerRadius={50}
                          outerRadius={70}
                          paddingAngle={2}
                          dataKey="amount"
                          nameKey="category"
                        >
                          {summary.topCategories.map((entry, index) => (
                            <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                          ))}
                        </Pie>
                        <Tooltip formatter={(value: number) => formatCurrency(value)} />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                ) : (
                  <div className="h-32 flex items-center justify-center text-muted-foreground text-sm">
                    No spending data this month.
                  </div>
                )}
                <div className="mt-4 space-y-2">
                  {summary.topCategories.slice(0,3).map((cat, i) => (
                    <div key={cat.category} className="flex justify-between items-center text-sm">
                      <div className="flex items-center gap-2">
                        <div className="w-2 h-2 rounded-full" style={{ backgroundColor: COLORS[i % COLORS.length] }} />
                        <span>{cat.category}</span>
                      </div>
                      <span className="font-medium">{formatCurrency(cat.amount)}</span>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          </div>
        </div>

      </div>
    </div>
  );
}

// Sub-component to load tasks since summary only has count
import { useListTasks } from "@workspace/api-client-react";
import { getListTasksQueryKey } from "@workspace/api-client-react";

function TaskListWidget() {
  const { data: tasks } = useListTasks();
  const queryClient = useQueryClient();
  const updateTask = useUpdateTask({
    mutation: {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getListTasksQueryKey() });
        queryClient.invalidateQueries({ queryKey: getGetDashboardSummaryQueryKey() });
      }
    }
  });

  if (!tasks) return null;

  const todayTasks = tasks.filter(t => !t.completed && t.dueAt && isToday(new Date(t.dueAt)));

  if (todayTasks.length === 0) return (
    <div className="p-8 text-center text-muted-foreground text-sm">
      All clear for today.
    </div>
  );

  return (
    <>
      {todayTasks.slice(0, 5).map(task => (
        <div key={task.id} className="flex items-center gap-3 p-4 hover:bg-muted/30 transition-colors">
          <Checkbox 
            checked={task.completed}
            onCheckedChange={(checked) => {
              updateTask.mutate({ id: task.id, data: { ...task, completed: !!checked } });
            }}
          />
          <span className="text-sm font-medium">{task.title}</span>
        </div>
      ))}
      {todayTasks.length > 5 && (
        <div className="p-4 text-center text-sm text-muted-foreground">
          + {todayTasks.length - 5} more
        </div>
      )}
    </>
  );
}
