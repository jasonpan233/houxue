"use client";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  TrendingUp,
  ArrowUpRight,
  ArrowDownRight,
  ArrowUpDown,
  BarChart3,
  ShieldCheck,
} from "lucide-react";
import { useState } from "react";
import {
  AiChatComposer,
  useAiChat,
} from "@/components/aiChatDrawer/ai-chat-drawer";

// ==================== HeroSection ====================

function HeroSection() {
  const { askAiQuestion, isAiChatLoading } = useAiChat();
  const [question, setQuestion] = useState("");

  const handleSubmit = () => {
    if (askAiQuestion(question)) {
      setQuestion("");
    }
  };

  return (
    <section className="relative overflow-hidden bg-gradient-to-b from-background to-muted/50 py-16 md:py-24">
      <div className="container mx-auto px-4 md:px-6">
        <div className="flex flex-col items-center gap-8 text-center">
          <div className="flex max-w-3xl flex-col gap-4">
            <h1 className="text-4xl font-bold tracking-tight sm:text-5xl md:text-6xl">
              智能财报分析
              <br />
              <span className="text-primary">投资更明智</span>
            </h1>

            <p className="text-lg text-muted-foreground md:text-xl max-w-2xl mx-auto">
              一键解析财务报表，可视化关键指标，助你快速识别优质标的，做出更明智的投资决策
            </p>
          </div>

          <AiChatComposer
            value={question}
            onValueChange={setQuestion}
            disabled={isAiChatLoading}
            onSubmit={handleSubmit}
            isLoading={isAiChatLoading}
            className="max-w-2xl"
          />

          <div className="grid grid-cols-3 gap-8 md:gap-16 pt-8">
            <div className="text-center">
              <div className="text-2xl md:text-3xl font-bold">2,000+</div>
              <div className="text-sm text-muted-foreground">覆盖港股</div>
            </div>
            <div className="text-center">
              <div className="text-2xl md:text-3xl font-bold">9</div>
              <div className="text-sm text-muted-foreground">关键指标</div>
            </div>
            <div className="text-center">
              <div className="text-2xl md:text-3xl font-bold">实时</div>
              <div className="text-sm text-muted-foreground">数据更新</div>
            </div>
          </div>
        </div>
      </div>

      <div className="absolute top-0 right-0 -z-10 h-full w-1/3 bg-gradient-to-l from-primary/5 to-transparent" />
      <div className="absolute bottom-0 left-0 -z-10 h-full w-1/3 bg-gradient-to-r from-primary/5 to-transparent" />
    </section>
  );
}

// ==================== MarketOverview ====================

interface MarketIndex {
  id: string;
  name: string;
  value: number;
  change: number;
  changePercent: number;
}

const mockIndices: MarketIndex[] = [
  {
    id: "sh000001",
    name: "上证指数",
    value: 3285.45,
    change: 25.32,
    changePercent: 0.78,
  },
  {
    id: "sz399001",
    name: "深证成指",
    value: 10876.23,
    change: -45.67,
    changePercent: -0.42,
  },
  {
    id: "cyb399006",
    name: "创业板指",
    value: 2198.56,
    change: 18.92,
    changePercent: 0.87,
  },
  {
    id: "hs300",
    name: "沪深300",
    value: 3856.78,
    change: 12.45,
    changePercent: 0.32,
  },
];

function MarketOverview() {
  return (
    <section className="py-12 md:py-16">
      <div className="container mx-auto px-4 md:px-6">
        <div className="mb-8">
          <h2 className="text-2xl font-bold tracking-tight md:text-3xl">
            市场概览
          </h2>
          <p className="mt-2 text-muted-foreground">主要指数实时行情一览</p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {mockIndices.map((index) => {
            const isPositive = index.change >= 0;
            const colorClass = isPositive ? "text-green-600" : "text-red-600";
            const bgClass = isPositive
              ? "bg-green-50 dark:bg-green-950/20"
              : "bg-red-50 dark:bg-red-950/20";

            return (
              <Card
                key={index.id}
                className={`cursor-pointer transition-all hover:shadow-md ${bgClass} border`}
              >
                <CardContent className="p-5">
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="font-semibold text-lg">{index.name}</h3>
                      {isPositive ? (
                        <ArrowUpRight className="h-5 w-5 text-green-600" />
                      ) : (
                        <ArrowDownRight className="h-5 w-5 text-red-600" />
                      )}
                    </div>

                    <div className="space-y-1">
                      <div className={`text-2xl font-bold ${colorClass}`}>
                        {index.value.toFixed(2)}
                      </div>
                      <div
                        className={`flex items-center gap-2 text-sm ${colorClass}`}
                      >
                        <span>
                          {isPositive ? "+" : ""}
                          {index.change.toFixed(2)}
                        </span>
                        <span className="rounded-full px-2 py-0.5 bg-background/80">
                          {isPositive ? "+" : ""}
                          {index.changePercent.toFixed(2)}%
                        </span>
                      </div>
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      </div>
    </section>
  );
}

// ==================== StockTableSection ====================

interface StockData {
  code: string;
  name: string;
  price: number;
  change: number;
  changePercent: number;
  volume: number;
  score: number;
}

const mockHotStocks: StockData[] = [
  {
    code: "600519",
    name: "贵州茅台",
    price: 1685.5,
    change: 32.5,
    changePercent: 1.97,
    volume: 125678,
    score: 92,
  },
  {
    code: "000858",
    name: "五粮液",
    price: 145.8,
    change: -2.3,
    changePercent: -1.55,
    volume: 234567,
    score: 88,
  },
  {
    code: "601318",
    name: "中国平安",
    price: 52.35,
    change: 0.85,
    changePercent: 1.65,
    volume: 456789,
    score: 85,
  },
  {
    code: "000333",
    name: "美的集团",
    price: 68.9,
    change: 1.2,
    changePercent: 1.77,
    volume: 198765,
    score: 90,
  },
  {
    code: "600036",
    name: "招商银行",
    price: 35.6,
    change: -0.4,
    changePercent: -1.11,
    volume: 567890,
    score: 87,
  },
];

const mockGainers: StockData[] = [
  {
    code: "300750",
    name: "宁德时代",
    price: 198.5,
    change: 15.8,
    changePercent: 8.65,
    volume: 345678,
    score: 95,
  },
  {
    code: "002594",
    name: "比亚迪",
    price: 285.3,
    change: 12.6,
    changePercent: 4.62,
    volume: 234567,
    score: 93,
  },
  {
    code: "601012",
    name: "隆基绿能",
    price: 28.9,
    change: 2.1,
    changePercent: 7.84,
    volume: 678901,
    score: 82,
  },
];

function ScoreBadge({ score }: { score: number }) {
  let variant: "default" | "secondary" | "destructive" = "default";
  if (score >= 90) variant = "default";
  else if (score >= 80) variant = "secondary";
  else variant = "destructive";

  return (
    <Badge variant={variant} className="min-w-[3rem] justify-center">
      {score}
    </Badge>
  );
}

function StockTableRow({ stock }: { stock: StockData }) {
  const isPositive = stock.change >= 0;
  const colorClass = isPositive ? "text-green-600" : "text-red-600";

  return (
    <TableRow className="cursor-pointer hover:bg-muted/50">
      <TableCell>
        <div>
          <div className="font-medium">{stock.name}</div>
          <div className="text-sm text-muted-foreground">{stock.code}</div>
        </div>
      </TableCell>
      <TableCell className="font-semibold">{stock.price.toFixed(2)}</TableCell>
      <TableCell>
        <div className={`flex items-center gap-1 ${colorClass}`}>
          {isPositive ? (
            <ArrowUpRight className="h-4 w-4" />
          ) : (
            <ArrowDownRight className="h-4 w-4" />
          )}
          <span>
            {isPositive ? "+" : ""}
            {stock.changePercent.toFixed(2)}%
          </span>
        </div>
      </TableCell>
      <TableCell className="text-right">
        {(stock.volume / 10000).toFixed(2)}万手
      </TableCell>
      <TableCell className="text-right">
        <ScoreBadge score={stock.score} />
      </TableCell>
    </TableRow>
  );
}

function StockTable({ data }: { data: StockData[] }) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>股票名称</TableHead>
          <TableHead>最新价</TableHead>
          <TableHead>
            <div className="flex items-center gap-1">
              涨跌幅
              <ArrowUpDown className="h-3 w-3" />
            </div>
          </TableHead>
          <TableHead className="text-right">成交量</TableHead>
          <TableHead className="text-right">
            <div className="flex items-center justify-end gap-1">
              财报评分
              <ArrowUpDown className="h-3 w-3" />
            </div>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {data.map((stock) => (
          <StockTableRow key={stock.code} stock={stock} />
        ))}
      </TableBody>
    </Table>
  );
}

function StockTableSection() {
  const [activeTab, setActiveTab] = useState("hot");

  return (
    <section className="py-12 md:py-16 bg-muted/30">
      <div className="container mx-auto px-4 md:px-6">
        <div className="mb-8">
          <h2 className="text-2xl font-bold tracking-tight md:text-3xl">
            热门股票行情
          </h2>
          <p className="mt-2 text-muted-foreground">
            实时跟踪热门股票表现，结合财报评分辅助投资决策
          </p>
        </div>

        <Card>
          <CardHeader className="pb-3">
            <Tabs defaultValue="hot" onValueChange={setActiveTab}>
              <div className="flex items-center justify-between">
                <CardTitle className="text-lg">股票行情</CardTitle>
                <TabsList>
                  <TabsTrigger value="hot">热门股票</TabsTrigger>
                  <TabsTrigger value="gainers">涨幅榜</TabsTrigger>
                </TabsList>
              </div>
            </Tabs>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto">
              <Tabs
                defaultValue="hot"
                value={activeTab}
                onValueChange={setActiveTab}
              >
                <TabsContent value="hot" className="mt-0">
                  <StockTable data={mockHotStocks} />
                </TabsContent>
                <TabsContent value="gainers" className="mt-0">
                  <StockTable data={mockGainers} />
                </TabsContent>
              </Tabs>
            </div>
          </CardContent>
        </Card>
      </div>
    </section>
  );
}

// ==================== FeaturesSection ====================

interface FeatureCardProps {
  icon: React.ReactNode;
  title: string;
  description: string;
  features: string[];
}

function FeatureCard({ icon, title, description, features }: FeatureCardProps) {
  return (
    <Card className="transition-all hover:shadow-md">
      <CardHeader>
        <div className="mb-2 flex h-12 w-12 items-center justify-center rounded-lg bg-primary/10 text-primary">
          {icon}
        </div>
        <CardTitle className="text-xl">{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="space-y-2">
          {features.map((feature, index) => (
            <li key={index} className="flex items-start gap-2 text-sm">
              <div className="mt-1 h-1.5 w-1.5 rounded-full bg-primary" />
              <span className="text-muted-foreground">{feature}</span>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

const features = [
  {
    icon: <BarChart3 className="h-6 w-6" />,
    title: "财务报表可视化",
    description: "直观展示财务数据，快速识别趋势与异常",
    features: [
      "收入、利润、现金流趋势图表",
      "资产负债表结构分析",
      "同比/环比数据对比",
      // "一键导出高清图表",
    ],
  },
  {
    icon: <TrendingUp className="h-6 w-6" />,
    title: "关键指标分析",
    description: "9大 核心指标，全面评估股票价值",
    features: [
      "PE、PB、ROE 等估值指标",
      "毛利率、净利率盈利能力",
      "资产负债率健康度评估",
      // "杜邦分析拆解",
    ],
  },
  {
    icon: <ShieldCheck className="h-6 w-6" />,
    title: "智能风险评估",
    description: "AI 驱动的风险预警，提前规避风险",
    features: [
      "财务造假风险检测",
      "债务风险预警",
      // "行业对比分析",
      "综合评分体系",
    ],
  },
];

function FeaturesSection() {
  return (
    <section className="py-12 md:py-16">
      <div className="container mx-auto px-4 md:px-6">
        <div className="mb-10 text-center">
          <h2 className="text-2xl font-bold tracking-tight md:text-3xl">
            强大的财报分析功能
          </h2>
          <p className="mt-3 text-muted-foreground md:text-lg">
            一站式财务分析工具，助你成为更专业的投资者
          </p>
        </div>

        <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {features.map((feature) => (
            <FeatureCard
              key={feature.title}
              icon={feature.icon}
              title={feature.title}
              description={feature.description}
              features={feature.features}
            />
          ))}
        </div>
      </div>
    </section>
  );
}

// ==================== Main Page ====================

function Home() {
  return (
    <>
      <HeroSection />
      {/* <MarketOverview /> */}
      {/* <StockTableSection /> */}
      <FeaturesSection />
    </>
  );
}

export default Home;
