# Глава 2. Модели, миграции и база данных BBoard

> **Проект главы:** заменяем статический массив «объявлений» на главной странице
> настоящими данными из базы. Спроектируем и создадим схему данных доски объявлений:
> категории-дерево, объявления со статусами, пользователей, — напишем миграции, модели
> с типизированными связями, enum статусов, фабрики и сидеры.

---

## 2.1. Введение

Данные — сердце любой доски объявлений. Прежде чем делать формы, поиск и загрузку
картинок, нужно ответить на фундаментальные вопросы: **в каких таблицах** хранятся
объявления, **как они связаны** с пользователями и категориями, какие **ограничения**
накладывает база, чтобы мусор (объявление без автора или с отрицательной ценой) был
невозможен в принципе.

**Бизнес-задача этой главы.** Мы закладываем фундамент всего BBoard:

- спроектируем схему: `users` → `listings`, древовидные `categories`;
- создадим таблицы **миграциями** — с воспроизводимой историей изменений схемы;
- опишем данные **моделями Eloquent** с типизированными связями и **enum** статусов;
- наполним базу тестовыми данными через **фабрики и сидеры**;
- выведем на главной странице **реальные объявления из БД** вместо массива из главы 1.

**Почему это важно.** Ошибки в схеме данных — самые дорогие: миграция «поля» правится
за час, а неудачная модель данных (нет индексов, неправильные связи) тормозит проект
месяцами. Поэтому в этой главе мы не просто пишем код, а **проектируем** — и обсуждаем
каждое решение.

> **Откуда возьмётся `users`?** Эта таблица уже существует: Laravel создаёт её своей
> миграцией при установке проекта. Наша задача — связать её с объявлениями.

---

## 2.2. Теоретическая база

### 2.2.1. Реляционная модель: сущности и связи

Реляционная база данных хранит данные в **таблицах**: каждая строка — одна сущность
(пользователь, объявление), каждый столбец — её атрибут. Строки однозначно
идентифицируются **первичным ключом** (`id` — автоинкрементное число в Laravel).

Вся мощь реляционной модели — в **связях** между таблицами:

| Тип связи | Пример в BBoard | Как реализуется |
|---|---|---|
| **Один-ко-многим (1:N)** | Пользователь размещает много объявлений | FK `user_id` в таблице `listings` |
| **Самоссылочная 1:N** | Категория содержит дочерние категории | FK `parent_id` в таблице `categories` |
| **Один-к-одному (1:1)** | Объявление и его детальная карточка | FK с `unique()`-ограничением |
| **Многие-ко-многим (M:N)** | Пользователи добавляют объявления в избранное | Промежуточная таблица (pivot) |

**Внешний ключ (Foreign Key, FK)** — это ограничение целостности: база **не даст**
создать объявление с `user_id`, которого не существует, и не даст удалить
пользователя, у которого есть объявления (или удалит/обнулит связанные строки —
в зависимости от правила `ON DELETE`, о них в практике).

**Планируемая схема BBoard** (в этой главе создаём первые три сущности):

```text
┌─────────────┐        ┌──────────────────┐        ┌─────────────┐
│    users    │        │    categories    │        │   listings  │
├─────────────┤        ├──────────────────┤        ├─────────────┤
│ id          │        │ id               │        │ id          │
│ name        │───1:N──│ ...              │        │ user_id  ───│──→ users.id
│ email       │   │    │ parent_id (null) │◄──self─│ category_id │──→ categories.id
│ password    │   │    │ slug (unique)    │        │ title       │
│ created_at  │   │    └──────────────────┘        │ slug(unique)│
└─────────────┘   │                                │ price (null)│
                  └────────────────────────────────│ description │
                      у каждого объявления         │ status      │
                      ровно один автор             │ published_at│
                                                   └─────────────┘

Запланировано на будущие главы:
  listings 1:N listing_images   (глава 6 — изображения)
  users  N:M listings  → favorites (pivot)   (глава 8 — избранное)
```

### 2.2.2. Миграции — система контроля версий схемы

**Миграция** — это PHP-класс, описывающий одно изменение схемы базы: создать таблицу,
добавить колонку, построить индекс. Laravel хранит список выполненных миграций
в служебной таблице `migrations` и умеет накатывать новые (`migrate`) и откатывать
последнюю партию (`migrate:rollback`).

Зачем это нужно:

- **Воспроизводимость.** Новый разработчик (или CI-сервер) выполняет
  `php artisan migrate` — и получает точно такую же базу, как у вас.
- **История изменений.** Git хранит историю кода, миграции — историю схемы. Видно,
  когда и зачем добавилась колонка.
- **Безопасный деплой.** Изменения схемы применяются к боевому серверу командой,
  а не «руками в phpMyAdmin».

Миграция имеет два метода:

- `up()` — применить изменение;
- `down()` — откатить его (должен быть зеркальным отражением `up()`).

**Важное правило на всю карьеру:** миграция, попавшая в общий репозиторий или на
продакшен, **не редактируется**. Нужно изменить схему — создаёте *новую* миграцию.
Локально, пока база тестовая, можно безжалостно использовать
`php artisan migrate:fresh` — пересоздать всё с нуля.

### 2.2.3. Eloquent ORM и паттерн ActiveRecord

**ORM (Object-Relational Mapping)** — прослойка, которая представляет таблицы
классами, а строки — объектами. **Eloquent** реализует паттерн **ActiveRecord**:
модель сама знает, как сохраниться, обновиться и удалиться.

Конвенции Eloquent (фреймворк «договорился» за вас):

| Код | Соглашение |
|---|---|
| Класс `Listing` | Таблица `listings` (snake_case, множественное число) |
| `Category` → `categories` | Laravel сам знает неправильные формы (foot → feet) |
| Свойство `$table` не задано | Имя таблицы выводится из имени класса |
| Колонки `created_at`, `updated_at` | Заполняются автоматически (`timestamps()`) |
| Метод `user()` с `belongsTo` | FK ищется как `user_id` |

Запись через модель — это **подготовленные выражения** с привязкой параметров,
поэтому SQL-инъекции через данные вам не страшны (XSS в шаблонах — отдельная
история, про неё помним из главы 1).

**Mass assignment (массовое присвоение).** `Listing::create($request->all())`
записывает в модель всё, что пришло из формы, — в том числе то, чего пользователь
отправлять не должен (например, `status: active` в обход модерации). Защита —
белый список `$fillable`: колонки, которые разрешено заполнять «оптом». Мы будем
заполнять `$fillable` **явным списком**, а не `$guarded = []` — это безопасный вариант
по умолчанию.

### 2.2.4. PHP-enum'ы вместо «магических строк»

Статус объявления — это фиксированный набор значений. Хранить его строками,
разбросанными по коду (`where('status', 'actve')` — и опечатка не найдётся никогда),
— источник трудновыловимых багов. Решение PHP 8.1+ — **backed enum**:

```php
enum ListingStatus: string
{
    case Draft = 'draft';
    case Active = 'active';
}
```

Eloquent умеет приводить значение колонки к enum и обратно через **каст**
`'status' => ListingStatus::class`. После этого в коде невозможно передать
несуществующий статус — его просто нет в типе. В базе при этом хранится обычная
строка: база данных остаётся простой и переносимой (в отличие от нативного
SQL-типа `ENUM`, который не поддерживается SQLite и неудобен в миграциях).

---

## 2.3. Практика: строим схему данных BBoard

### 2.3.0. Шаг 0. Проектируем таблицу `listings`

Прежде чем писать код, ответим на вопросы продукта. Что должно быть у объявления?

| Колонка | Тип | Почему так |
|---|---|---|
| `id` | PK | Автоинкремент, `foreignId()` в связанных таблицах |
| `user_id` | FK → users | Кто разместил; каскадное удаление вместе с автором |
| `category_id` | FK → categories | Категория; удалять категорию с объявлениями нельзя |
| `title` | `string(120)` | Заголовок; ограничим длину, чтобы влезал в интерфейс |
| `slug` | `string(160)`, unique | Понятный URL: `/obyavlenie/velosiped-stels-1234` |
| `price` | `decimal(12,2)`, **nullable** | Деньги — никогда не float; null = «Цена не указана» |
| `description` | `text` | Свободный текст, длина заранее неизвестна |
| `status` | `string(20)` + индекс | Значение PHP-enum; статусы из главы-плана: draft, moderation, active, archived |
| `published_at` | `timestamp`, nullable | Дата публикации; null, пока объявление не активно |
| `created_at`, `updated_at` | timestamps | Стандарт Laravel |

**Два решения, на которые обратите внимание:**

1. **Деньги — `decimal`, а не `float`.** Числа с плавающей точкой хранятся приближённо:
   `0.1 + 0.2 ≠ 0.3`. Для денег это недопустимо. `DECIMAL(12,2)` — точный тип:
   до 12 знаков, из них 2 после запятой. Альтернатива, которую часто выбирают
   в финтехе, — целые «копейки» (`BIGINT`). Для доски объявлений `decimal` —
   золотая середина, и мы обсудим оба варианта.
2. **`published_at` отдельно от `created_at`.** Объявление создаётся (draft) раньше,
   чем публикуется. Сортировка «свежие» должна идти по дате публикации, а не создания.

### 2.3.1. Шаг 1. Enum статусов объявления

Enum'ы принято хранить в `app/Enums`. Создайте файл вручную
(генератора enum в Artisan нет):

```bash
mkdir -p app/Enums
```

`app/Enums/ListingStatus.php`:

```php
<?php

declare(strict_types=1);

namespace App\Enums;

enum ListingStatus: string
{
    case Draft = 'draft';
    case Moderation = 'moderation';
    case Active = 'active';
    case Archived = 'archived';

    /**
     * Человекочитаемое название статуса — для интерфейса.
     * match-выражение exhaustive: забудете вариант — PHP укажет на ошибку.
     */
    public function label(): string
    {
        return match ($this) {
            self::Draft => 'Черновик',
            self::Moderation => 'На модерации',
            self::Active => 'Активно',
            self::Archived => 'В архиве',
        };
    }
}
```

Метод `label()` — первое правило «умного» enum'а: **текст для интерфейса живёт
внутри enum'а**, а не в шаблонах и не в переводах-словарях. Бэкенд-значение
(`'draft'`) и отображение не разъезжаются.

### 2.3.2. Шаг 2. Миграции: категории и объявления

Генерируем модели сразу с миграциями:

```bash
php artisan make:model Category -m
php artisan make:model Listing -m
```

Флаг `-m` создаёт рядом с моделью заготовку миграции. Файлы попадут в
`database/migrations/` с именем вида `2025_01_15_101200_create_categories_table.php`
— **префикс с датой и временем задаёт порядок выполнения**, поэтому важно, что мы
создали категории *раньше* объявлений: `listings` ссылается на `categories` по FK.

**Миграция категорий** — откройте
`database/migrations/..._create_categories_table.php`:

```php
<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('categories', function (Blueprint $table): void {
            $table->id();
            $table->string('name', 100);
            $table->string('slug', 120)->unique();
            // Самоссылочная связь: null — категория корневая.
            // Если родителя удалят, дети не пропадут, а станут корневыми.
            $table->foreignId('parent_id')
                ->nullable()
                ->constrained('categories')
                ->nullOnDelete();
            $table->unsignedSmallInteger('sort_order')->default(0);
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('categories');
    }
};
```

Разбор ключевых строк:

- `foreignId('parent_id')` создаёт колонку `BIGINT UNSIGNED`; `constrained()` добавляет
  настоящий FK; `nullOnDelete()` — правило `ON DELETE SET NULL`.
- `unique()` на slug — на slug'и будут вести URL, они обязаны быть уникальными,
  база это гарантирует даже при гонке двух одновременных запросов.

**Миграция объявлений** — `database/migrations/..._create_listings_table.php`:

```php
<?php

declare(strict_types=1);

use App\Enums\ListingStatus;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('listings', function (Blueprint $table): void {
            $table->id();
            // Автор. Объявление не может существовать без владельца:
            // пользователь удалён — его объявления удалены вместе с ним.
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            // Категория. Удаление категории, в которой есть объявления,
            // запрещаем на уровне БД (restrictOnDelete).
            $table->foreignId('category_id')->constrained()->restrictOnDelete();
            $table->string('title', 120);
            $table->string('slug', 160)->unique();
            $table->decimal('price', 12, 2)->nullable();
            $table->text('description');
            $table->string('status', 20)
                ->default(ListingStatus::Draft->value)
                ->index();
            $table->timestamp('published_at')->nullable();
            $table->timestamps();

            // Составной индекс под главную выборку доски:
            // «активные объявления, свежие сверху».
            $table->index(['status', 'published_at']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('listings');
    }
};
```

**Почему у `user_id` и `category_id` разные правила удаления** — это архитектурное
решение, а не случайность:

| Правило `ON DELETE` | Что происходит | Когда выбирать |
|---|---|---|
| `cascadeOnDelete()` | Связанные строки удаляются вместе с родителем | Дочерние данные не имеют смысла без родителя (объявления без автора) |
| `restrictOnDelete()` | БД отклонит удаление родителя ошибкой | Дочерние данные ценны сами по себе (объявления не должны исчезнуть из-за удаления категории) |
| `nullOnDelete()` | FK становится NULL | Связь необязательна (дочерняя категория становится корневой) |

По умолчанию (`constrained()` без правила) действует `restrict` — самый безопасный
вариант: пока вы явно не решили, что делать с «детьми», база не даст молча потерять
данные.

`->index()` на `status` и составной индекс `['status', 'published_at']`: главная
страница всегда запрашивает активные объявления в порядке публикации. Составной
индекс покрывает оба условия сразу — об индексах подробнее поговорим в главе про
оптимизацию, а привычка индексировать под типовые запросы закладывается уже сейчас.

Применяем миграции:

```bash
php artisan migrate
```

И посмотрите, что получилось:

```bash
php artisan migrate:status
php artisan db:show --table=listings
```

### 2.3.3. Шаг 3. Модели Category и Listing

**`app/Models/Category.php`:**

```php
<?php

declare(strict_types=1);

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

final class Category extends Model
{
    protected $fillable = [
        'name',
        'slug',
        'parent_id',
        'sort_order',
    ];

    /** Родительская категория (null у корневых). */
    public function parent(): BelongsTo
    {
        return $this->belongsTo(self::class, 'parent_id');
    }

    /** Дочерние категории. */
    public function children(): HasMany
    {
        return $this->hasMany(self::class, 'parent_id')
            ->orderBy('sort_order');
    }

    /** Все объявления категории (без учёта вложенных — см. задачи). */
    public function listings(): HasMany
    {
        return $this->hasMany(Listing::class);
    }
}
```

**`app/Models/Listing.php`:**

```php
<?php

declare(strict_types=1);

namespace App\Models;

use App\Enums\ListingStatus;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

final class Listing extends Model
{
    /** @use HasFactory<\Database\Factories\ListingFactory> */
    use HasFactory;

    protected $fillable = [
        'user_id',
        'category_id',
        'title',
        'slug',
        'price',
        'description',
        'status',
        'published_at',
    ];

    /**
     * Касты: во что превращать «сырые» значения колонок.
     * В Laravel 11+ метод casts() пришёл на смену свойству $casts.
     */
    protected function casts(): array
    {
        return [
            'price' => 'decimal:2',
            'status' => ListingStatus::class,
            'published_at' => 'datetime',
        ];
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function category(): BelongsTo
    {
        return $this->belongsTo(Category::class);
    }

    /*
     | Query-скоупы: переиспользуемые куски запросов.
     | Вызов: Listing::query()->active()->latest('published_at')
     */
    public function scopeActive(Builder $query): void
    {
        $query->where('status', ListingStatus::Active);
    }

    public function scopePublished(Builder $query): void
    {
        $query->active()
            ->whereNotNull('published_at')
            ->where('published_at', '<=', now());
    }
}
```

На что обратить внимание:

- **Связи — методы с типом возврата** `BelongsTo` / `HasMany`. Строгая типизация
  превращает опечатку в имени связи в ошибку IDE/статики, а не в тихий `null` в рантайме.
- **`casts()` — сердце модели.** Благодаря ему `$listing->status` — это **объект enum**
  (`ListingStatus::Active`), а не строка; `$listing->published_at` — объект Carbon
  с методами `format()`, `diffForHumans()` и т. д.
- **`scopeActive()`** — именованный «кирпичик» запроса. Префикс `scope` отбрасывается:
  вызывается как `->active()`. Скоупы — правильное место для бизнес-условий выборки:
  «активно» определяется в одном месте, а не в десяти контроллерах.
- **`$fillable` — явный белый список.** Мы вернёмся к нему в главе про формы: он
  защитит от записи в `status` и `user_id` злоумышленником через массовое присвоение.

Не забудьте связать пользователя с объявлениями — добавьте метод в модель
`app/Models/User.php` (остальной код Laravel там не трогаем):

```php
use App\Models\Listing;
use Illuminate\Database\Eloquent\Relations\HasMany;

public function listings(): HasMany
{
    return $this->hasMany(Listing::class);
}
```

### 2.3.4. Шаг 4. Фабрики и сидеры: тестовые данные

**Фабрика** описывает, как сгенерировать «правдоподобную» строку таблицы; **сидер**
собирает из фабрик стартовый набор данных. Это инструменты разработки и тестов —
на продакшене сидеры с фейковыми данными не запускают.

`php artisan make:factory ListingFactory` и `php artisan make:factory CategoryFactory`
(или создайте файлы вручную):

```php
<?php

declare(strict_types=1);

namespace Database\Factories;

use App\Models\Category;
use Illuminate\Database\Eloquent\Factories\Factory;
use Illuminate\Support\Str;

final class CategoryFactory extends Factory
{
    public function definition(): array
    {
        $name = ucfirst($this->faker->unique()->words(2, true));

        return [
            'name' => $name,
            'slug' => Str::slug($name),
            'sort_order' => 0,
        ];
    }
}
```

```php
<?php

declare(strict_types=1);

namespace Database\Factories;

use App\Enums\ListingStatus;
use App\Models\Category;
use App\Models\Listing;
use App\Models\User;
use Illuminate\Database\Eloquent\Factories\Factory;
use Illuminate\Support\Str;

final class ListingFactory extends Factory
{
    protected $model = Listing::class;

    public function definition(): array
    {
        $title = ucfirst($this->faker->unique()->words(4, true));

        return [
            'user_id' => User::factory(),
            'category_id' => Category::factory(),
            'title' => $title,
            // Суффикс-число гарантирует уникальность slug при одинаковых словах.
            'slug' => Str::slug($title).'-'.$this->faker->unique()->numberBetween(1000, 9999),
            'price' => $this->faker->randomFloat(2, 300, 150000),
            'description' => $this->faker->paragraph(5),
            'status' => ListingStatus::Active,
            'published_at' => $this->faker->dateTimeBetween('-30 days'),
        ];
    }
}
```

Обратите внимание на `User::factory()` и `Category::factory()` **внутри определения**:
при создании объявления Laravel сам создаст и автора, и категорию, если их не передали.
Это ленивая сборка связей — очень удобно для тестов.

**Сидер** — `database/seeders/DatabaseSeeder.php`. Здесь мы хотим *осмысленное*
дерево категорий (не случайные слова), а объявления сгенерируем фабрикой и
«переработаем» существующих пользователей и категории методом `recycle()`:

```php
<?php

declare(strict_types=1);

namespace Database\Seeders;

use App\Models\Category;
use App\Models\Listing;
use App\Models\User;
use Illuminate\Database\Seeder;

final class DatabaseSeeder extends Seeder
{
    public function run(): void
    {
        // ── Дерево категорий ─────────────────────────────────────────
        $electronics = Category::query()->create([
            'name' => 'Электроника', 'slug' => 'elektronika', 'sort_order' => 1,
        ]);
        $transport = Category::query()->create([
            'name' => 'Транспорт', 'slug' => 'transport', 'sort_order' => 2,
        ]);
        $home = Category::query()->create([
            'name' => 'Для дома и дачи', 'slug' => 'dom-i-dacha', 'sort_order' => 3,
        ]);

        Category::query()->create([
            'name' => 'Телефоны', 'slug' => 'telefony', 'sort_order' => 1,
            'parent_id' => $electronics->id,
        ]);
        Category::query()->create([
            'name' => 'Ноутбуки', 'slug' => 'noutbuki', 'sort_order' => 2,
            'parent_id' => $electronics->id,
        ]);
        Category::query()->create([
            'name' => 'Автомобили', 'slug' => 'avtomobili', 'sort_order' => 1,
            'parent_id' => $transport->id,
        ]);

        // ── Пользователи и объявления ────────────────────────────────
        $users = User::factory()->count(5)->create();
        $categories = Category::query()->get();

        // recycle(): фабрика не будет плодить новых пользователей
        // и категории, а возьмёт их из переданных коллекций.
        Listing::factory()
            ->count(40)
            ->recycle([$users, $categories])
            ->create();
    }
}
```

Запускаем пересоздание базы с наполнением:

```bash
php artisan migrate:fresh --seed
```

Проверить результат можно в tinker — интерактивной консоли Laravel:

```bash
php artisan tinker
```

```php
App\Models\Listing::count();                       // 40
App\Models\Category::count();                      // 6
App\Models\Listing::first()->status->label();      // "Активно" — работает enum-каст
App\Models\Listing::first()->category->name;       // связь поднялась из БД
```

### 2.3.5. Шаг 5. Ловим N+1 до того, как он вас укусит

Прежде чем выводить данные, настроим страховку. **Проблема N+1** — классическая
ошибка ORM: в цикле `foreach ($listings as $listing)` вы обращаетесь к
`$listing->category->name`, и **на каждое** объявление улетает отдельный SQL-запрос
за категорией. 40 объявлений = 41 запрос. На главной странице доски объявлений
с тысячами строк это убийца производительности, который *не виден* в коде.

Решение — **жадная загрузка (eager loading)**: `Listing::with('category')` выполняет
два запроса: один за объявлениями, второй «WHERE IN» за всеми их категориями.

А чтобы ошибка не проскочила незамеченной, включим в разработке строгий режим:
`app/Providers/AppServiceProvider.php`:

```php
<?php

declare(strict_types=1);

namespace App\Providers;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\ServiceProvider;

final class AppServiceProvider extends ServiceProvider
{
    public function register(): void
    {
        //
    }

    public function boot(): void
    {
        // В dev-окружении ленивая загрузка связей кидает исключение:
        // забытый with() обнаружится сразу, а не в продакшене под нагрузкой.
        Model::preventLazyLoading(! $this->app->isProduction());
    }
}
```

Теперь любой «забытый» `with()` упадёт с понятным исключением прямо на вашей машине.

### 2.3.6. Шаг 6. Главная страница на реальных данных

Обновляем `app/Http/Controllers/HomeController.php`:

```php
<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Models\Listing;
use Illuminate\View\View;

final class HomeController extends Controller
{
    public function __invoke(): View
    {
        $listings = Listing::query()
            ->published()                       // скоуп: активные и уже опубликованные
            ->with(['category', 'user:id,name']) // жадная загрузка, N+1 вне закона
            ->latest('published_at')            // свежие сверху
            ->limit(8)
            ->get();

        return view('home', [
            'listings' => $listings,
        ]);
    }
}
```

Обратите внимание на `user:id,name` — жадную загрузку **с выбором колонок**.
В карточке нам нужны только имя и id автора; тянуть целиком строку пользователя
(включая хэш пароля!) в шаблон незачем. Это и по скорости, и по гигиене данных
правильный приём.

Обновляем карточку объявления в `resources/views/home.blade.php`
(стили из главы 1 остаются; приводим блок сетки):

```blade
<main>
    <h1>Свежие объявления</h1>

    <div class="grid">
        @forelse ($listings as $listing)
            <article class="card">
                <p class="city">{{ $listing->category->name }}</p>
                <h3>{{ $listing->title }}</h3>

                <p class="price">
                    @if ($listing->price !== null)
                        {{ number_format((float) $listing->price, thousands_separator: ' ') }} ₽
                    @else
                        <em>Цена не указана</em>
                    @endif
                </p>

                <p class="city">
                    {{ $listing->user->name }}
                    · {{ $listing->published_at->format('d.m.Y') }}
                </p>
            </article>
        @empty
            <p>Пока ничего не продаётся — станьте первым продавцом!</p>
        @endforelse
    </div>
</main>
```

Новые приёмы в шаблоне:

- **`@forelse ... @empty`** — цикл с веткой для пустой выборки. Обязательный элемент
  любого каталога: пустое состояние (`empty state`) — часть UX.
- **`$listing->published_at->format(...)`** — благодаря касту `datetime` мы работаем
  с объектом Carbon, а не со строкой.
- **`(float)` перед `number_format`** — каст `decimal:2` возвращает *строку*
  (так Eloquent гарантирует точность денег), а `number_format` принимает число.
  Явное приведение фиксирует это несоответствие прямо в месте использования.

**Чек-лист главы:**

- [ ] `php artisan migrate:fresh --seed` проходит без ошибок
- [ ] В tinker: `Listing::first()->status` — объект enum, а не строка
- [ ] На главной странице выводятся 8 карточек из БД с категорией и автором
- [ ] Категории образуют дерево (в tinker: `Category::where('parent_id', 1)->get()`)
- [ ] Удалив в tinker категорию с объявлениями, получаете ошибку FK — это хорошо

---

## 2.4. Подводные камни и Best Practices

1. **Редактирование применённых миграций.** Поменяли колонку в старой миграции,
   а `migrate` молчит? Логично: эта миграция уже в журнале. Правило: локально —
   `migrate:fresh` (данные тестовые!), в репозитории — только новая миграция.

2. **`migrate:fresh` на продакшене стирает базу.** `fresh` = drop всех таблиц.
   Команды `migrate:fresh`, `db:wipe`, `--seed` в проде — только осознанно; в главе
   про деплой мы поставим на них защиту (`prohibit` в `AppServiceProvider`).

3. **N+1 — тихий убийца.** Симптом: страница «вдруг» тормозит при росте данных.
   Привычки: всегда `with()` под циклы в шаблонах; `preventLazyLoading()` в dev;
   смотреть на число запросов (в dev удобно установить пакет Laravel Debugbar —
   он покажет все запросы страницы).

4. **`$guarded = []` — дыра в безопасности.** Так писать нельзя ни в учебном, ни в
   рабочем коде: открывает все поля для массового присвоения, включая `status`
   и чужой `user_id`. Мы всегда пишем явный `$fillable`.

5. **Порядок миграций = порядок создания.** FK на ещё не созданную таблицу —
   классическая ошибка «на свежей базе падает, у меня работало». Если случилось —
   переименовывайте файл миграции, меняя timestamp-префикс (именно так миграции
   сортируются).

6. **Деньги не хранят во float.** И не делают арифметику денег на `float` в PHP.
   Наш выбор: `DECIMAL(12,2)` в БД, строка от Eloquent, явный `(float)`/`number_format`
   только в момент вывода. Для сложных денежных расчётов — библиотека
   `brick/money` (вернёмся к этому, когда появятся платежи).

7. **Не терпите «магические строки» статусов.** `where('status', 'active')` в
   десяти местах — десять шансов опечататься. Enum + скоуп `published()` —
   один источник истины.

8. **SQLite и MySQL — не близнецы.** Для обучения SQLite идеален, но помните:
   `->comment()` у колонок в SQLite игнорируется, полнотекстовый поиск и некоторые
   типы индексов отличаются. Когда переключимся на MySQL (глава про деплой),
   код моделей не изменится — изменится только `.env`. Это и есть плюс ORM.

9. **Уникальность slug — ответственность приложения и БД вместе.** База гарантирует
   уникальность (ошибка при дубликате), но проверка «занят ли slug» перед вставкой
   и генерация суффикса — задача кода. В главе про CRUD сделаем сервис-метод
   генерации корректных slug'ов.

---

## 2.5. Резюме главы

- Спроектировали схему BBoard: `users 1—N listings`, самоссылочные `categories`,
  продумали будущие связи (изображения, избранное).
- Освоили **миграции**: `up()/down()`, FK с правилами `cascadeOnDelete()`,
  `restrictOnDelete()`, `nullOnDelete()`, индексы под типовые запросы, порядок
  выполнения по timestamp-префиксу.
- Написали модели Eloquent с **явным `$fillable`**, типизированными связями,
  **кастами** (`decimal:2`, `datetime`, enum) и **query-скоупами** (`published()`).
- Ввели **PHP-enum** `ListingStatus` со значением в БД (string-backed) и методом
  `label()` для интерфейса.
- Собрали тестовые данные **фабриками и сидером**, познакомились с `recycle()`.
- Настроили защиту от **N+1** (`preventLazyLoading`) и вывели на главную реальные
  данные с жадной загрузкой `with(['category', 'user:id,name'])`.

---

## 2.6. Задачи для самостоятельного выполнения

### Задача 1. Состояние товара ★

На досках объявлений у вещей есть состояние: «Новое» или «Б-у».

1. Создайте enum `App\Enums\ListingCondition` (string-backed: `new`, `used`)
   с методом `label()`.
2. Новой миграцией добавьте в `listings` колонку `condition`
   (по аналогии со `status`, default `used`).
3. Добавьте значение в фабрику (`$this->faker->randomElement([...])`) и в `$fillable`.
4. Выведите бейдж с состоянием на карточке главной страницы.

**Проверка себя:** `php artisan migrate:fresh --seed` проходит; на карточках
видно «Новое»/«Б-у»; попытка записать в колонку значение `broken` невозможна
на уровне кода — такого case в enum нет.

### Задача 2. Счётчик просмотров и «популярное» ★★

Продавцам важно знать, сколько людей видело объявление.

1. Новой миграцией добавьте колонку `views_count` (`unsignedBigInteger`, default 0).
2. Добавьте её в `$fillable` и в фабрику (`numberBetween(0, 5000)`).
3. Напишите query-скоуп `scopePopular(Builder $query)` — сортировка по убыванию
   просмотров. Вызов: `Listing::query()->published()->popular()`.
4. На главной странице выведите число просмотров под ценой.

**Со звёздочкой:** подумайте и ответьте письменно (можно в README проекта):
почему для реального счётчика просмотров вместо `UPDATE ... views_count + 1`
на каждый показ страницы в больших проектах используют очереди или Redis?
Вернёмся к этому ответу в главе про оптимизацию.

### Задача 3. Города как сущность ★★★

Сейчас город — это поле автора, но поиск «по городу» — ключевая функция досок
объявлений. Города должны быть отдельной таблицей.

1. Создайте модель `City` с миграцией: колонки `name` (string) и `slug` (unique).
2. Новой миграцией добавьте в `users` колонку `city_id` (FK, nullable,
   `nullOnDelete()` — подумайте, почему nullable и почему не cascade).
3. Свяжите модели: `User belongsTo City`, `City hasMany User`.
4. Обновите сидер: создайте 4–5 городов и назначьте их фабричным пользователям
   (подсказка: `User::factory()->recycle($cities)` или состояние фабрики).
5. На карточке объявления выводите город **автора** через цепочку связей:
   `$listing->user->city->name`.

**Главный подвох задачи:** не забыть дописать город в жадную загрузку контроллера —
`with(['category', 'user.city'])`. Если после этого страница падает с исключением
о ленивой загрузке — вы всё сделали правильно, режим строгости ловит именно такие
места. Исправьте загрузку, а не отключайте проверку.

---

*В следующей главе мы сделаем BBoard по-настоящему живым: регистрация, вход и выход,
хэширование паролей, сессии, защищённые маршруты — и первый middleware в жизни
проекта. Все формы будут готовы к приёму настоящих пользователей.*
