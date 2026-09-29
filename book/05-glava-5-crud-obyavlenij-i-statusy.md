# Глава 5. CRUD объявлений и статусы

> **Проект главы:** BBoard учится принимать объявления. Сделаем полный цикл
> жизни объявления: создание с формой и валидацией, страница объявления,
> редактирование, удаление — и заработающие статусы (черновик → активно →
> в архиве). Правила валидации впервые переедут из контроллера в отдельные
> классы — Form Request'ы, как и было обещано.

---

## 5.1. Введение

Доска объявлений, на которой нельзя подать объявление, — это просто витрина.
Всё, что мы строили раньше, было подготовкой: база (глава 2), пользователи
(глава 3), навигация (глава 4). Теперь соединяем это в главный сценарий
сайта: **человек вошёл → заполнил форму → получил объявление → управление им**.

**Бизнес-задача этой главы:**

- форма **создания объявления**: заголовок, категория (дерево из главы 4),
  цена, описание;
- страница **объявления** с красивым адресом вида `/listings/velosiped-stels`;
- **редактирование и удаление** — но только своего объявления;
- **статусы по-настоящему**: черновик виден только автору, «Опубликовать»
  делает объявление видимым всем, «В архив» прячет;
- страница **«Мои объявления»** — личный кабинет продавца;
- и тихая революция в коде: **валидация переезжает из контроллера в
  Form Request** — время для этого пришло.

Эта глава — самая длинная пока. Зато после неё у BBoard появится всё главное,
а дальше книга будет наращивать детали: картинки, каталог, избранное.

---

## 5.2. Теоретическая база

### 5.2.1. Новые слова главы

| Слово | Что это простыми словами |
|---|---|
| **CRUD** | Четыре действия с данными: Create — создать, Read — прочитать, Update — изменить, Delete — удалить |
| **Form Request** | Отдельный класс с правилами валидации и проверкой прав; Laravel вызывает его до метода контроллера |
| **`validated()`** | Метод Form Request: возвращает только те поля, что прошли проверку |
| **Slug** | Человекочитаемый кусок адреса: `velosiped-stels` вместо `?id=17` |
| **Метод-спуфер `@method`** | Директива Blade, подсовывающая форме «настоящий» HTTP-метод (PUT, DELETE) — HTML-формы умеют только GET и POST |
| **Transition (переход статуса)** | Разрешённая смена статуса: черновик → активно. Смена «через ступеньку» запрещена |
| **403 Forbidden** | Ответ «вы вошли, но вам нельзя»; в отличие от 404 «такой страницы нет» |
| **Policy** | Класс с правилами «кто что может» — познакомимся в главе 9 |

### 5.2.2. CRUD — четыре глагола данных

Любая работа с данными в любом сайте сводится к четырём действиям — **CRUD**.
Посмотрите, как они раскладываются в Laravel:

| Действие | HTTP-метод | Адрес (пример) | Имя маршрута | Метод контроллера |
|---|---|---|---|---|
| Показать список | GET | `/listings` | `listings.index` | `index` |
| Форма создания | GET | `/listings/create` | `listings.create` | `create` |
| Сохранить нового | POST | `/listings` | `listings.store` | `store` |
| Показать один | GET | `/listings/{listing}` | `listings.show` | `show` |
| Форма правки | GET | `/listings/{listing}/edit` | `listings.edit` | `edit` |
| Сохранить правку | PUT/PATCH | `/listings/{listing}` | `listings.update` | `update` |
| Удалить | DELETE | `/listings/{listing}` | `listings.destroy` | `destroy` |

Две вещи, которые в таблице выглядят странно:

1. **Почему сохранение — POST на `/listings`, а правка — PUT на тот же адрес?**
   Адрес — это «что» (коллекция объявлений), метод — «что делаем» (создаём /
   меняем). Один адрес, разные глаголы — так устроен стандарт REST, на котором
   построен веб.
2. **Откуда PUT и DELETE, если HTML-формы умеют только GET и POST?** Для этого
   есть метод-спуфер: в форму добавляется директива `@method('PUT')`, которая
   подставляет скрытое поле `_method`. Laravel читает его и «делает вид», что
   пришёл PUT. Просто и официально поддерживается.

Заметьте симметрию: `create` — страница с формой, `store` — обработчик;
`edit` — страница, `update` — обработчик. Пара «показать форму + принять
форму» нам уже знакома по регистрации из главы 3.

### 5.2.3. Route::resource — семь маршрутов одной строкой

Семь маршрутов из таблицы пишутся одной командой:

```php
Route::resource('listings', ListingController::class);
```

Laravel создаст их все с именами и адресами из таблицы выше. Имена даются по
шаблону `listings.<действие>` — используйте их в шаблонах через `route()`,
как договорились в главе 1.

Команда `php artisan route:list` покажет готовую таблицу маршрутов — сверьте
её с нашей. Не нужны все семь — отсеките лишнее: `->only([...])` оставляет
перечисленное, `->except([...])` убирает перечисленное.

Правило безопасности, которое действует всегда: **маршруты, меняющие данные
(POST/PUT/DELETE), закрываем middleware `auth`**. Гость не должен иметь
возможность даже попытаться что-то создать или удалить.

### 5.2.4. Form Request — валидация переезжает в свой класс

В главе 3 мы предупреждали: пока правил мало, они живут в контроллере. В форме
объявления правил уже прилично, а в следующих главах их станет больше —
и контроллер превратится в свалку. Время переезда.

**Form Request** — отдельный класс, который Laravel внедряет в метод
контроллера вместо обычного `Request`:

```php
// Было (глава 3):
public function register(Request $request): RedirectResponse
{
    $data = $request->validate([...правила...]);
    // ...
}

// Стало:
public function store(StoreListingRequest $request): RedirectResponse
{
    $data = $request->validated();
    // ...
}
```

Что происходит под капотом: Laravel видит в аргументах метода Form Request и
**до вызова метода** делает две проверки:

- `authorize()` — «имеет ли право этот пользователь отправлять эту форму?»
  Вернёт `false` — посетитель получит **403**;
- `rules()` — валидация. Нашла ошибки — Laravel сам вернёт пользователя на
  форму с сообщениями и `old()`-данными, ровно как `$request->validate()`
  в главе 3. Контроллер просто не вызовется.

Контроллер после переезда занимается только делом: создать, перенаправить.
Проверки — в своём классе, который легко найти и легко протестировать. Это
тот же принцип, что с скоупами в главе 2: **правила живут в одном месте**.

Метод `validated()` возвращает **только проверенные поля**. Это скрытая
страховка: забыли правило — поле не пройдёт в `$data` (ошибка всплывёт сразу),
а лишние поля из формы протиснуться не смогут.

> **Сколько Form Request'ов?** По одному на форму: `StoreListingRequest` для
> создания, `UpdateListingRequest` для правки. Правила у них одинаковые,
> поэтому второй унаследует их от первого, а переопределит только проверку
> прав. Заметим это в коде шага 2.

### 5.2.5. Slug — адрес, который читает человек

Мы завели колонку `slug` ещё в главе 2 и обещали научиться её заполнять.
Сравните два адреса:

```text
/listings/17                    — что там? неизвестно
/listings/velosiped-stels-17    — понятно без перехода
```

Человекочитаемый адрес проще запомнить, им охотнее делятся, и поисковики
любят, когда в адресе есть слова из заголовка.

Генерация из заголовка — одна строка: `Str::slug('Велосипед Stels')` даст
`velosiped-stels`. Русские буквы транслитерируются, пробелы и знаки — в
дефисы, всё в нижнем регистре.

Сложность — **уникальность**. Два объявления «Велосипед Stels» дадут
одинаковый slug, а база (колонка `unique` из главы 2) второй не пропустит.
Схема решения:

```text
1. Придумали slug из заголовка.
2. Спросили базу: есть уже такой?
3. Есть — добавили -2 и спросили снова. Потом -3, -4...
4. Свободный вариант нашли — вернули.
```

Цикл с проверкой `exists()` — простой и достаточный. У него есть слабое место:
два человека могут одновременно проверить один и тот же slug (об этом — в
подводных камнях). Но последняя линия обороны — `unique` в базе — никого не
пропустит в любом случае.

**Slug рождается один раз** — при создании. При редактировании не трогаем:
поменяли заголовок → сменился адрес → все ссылки, закладки и выдача поиска
ведут в 404 (тот же аргумент, что с категориями в главе 4).

### 5.2.6. Жизненный цикл статуса

Статусы объявления мы придумали в главе 2 (enum `ListingStatus`), но пока
ими никто не управлял. Вводим **переходы** — разрешённые маршруты между
статусами:

```text
                ┌──────────────────────────┐
                │         (создание)       │
                ▼                          │
          ┌──────────┐   «Опубликовать»  ┌────────┐   «В архив»   ┌──────────┐
          │  draft   │ ────────────────→ │ active │ ────────────→ │ archived │
          │ черновик │ ←──────────────── │ активно│               │  архив   │
          └──────────┘   «В черновики»   └────────┘               └──────────┘
                                                ▲                     │
                                                └─────────────────────┘
                                                  «Вернуть в работу»
```

Правила игры:

- новое объявление — всегда **draft**, никто его ещё не видел;
- **draft → active** — автор опубликовал: заполняется `published_at`;
- **active → draft** — автор передумал (опечатка в цене — вернись и исправь);
- **active → archived** — вещь продана, но объявление пусть живёт в архиве;
- **archived → draft** — вернули в работу, чтобы отредактировать и снова
  опубликовать.

Почему нельзя прыгать через ступеньку (archived → active одним нажатием)?
Бизнес-логика: из архива вещь сначала возвращают в черновики — обновляют
описание и цену — и только потом публикуют. Разрешённые переходы — это
**правила продукта, записанные кодом**.

Статус **moderation** пока стоит в стороне: он заработает в главе 9, когда
появятся модераторы и права. Enum мы тогда не тронем — просто вставим лишнюю
ступеньку в цепочку переходов.

Главное правило реализации: **статус меняется только методами-переходами**
(отдельные POST-маршруты, как выход из аккаунта), а не полем в форме
редактирования. Иначе любой сможет опубликовать себя, отправив форму с
подложенным `status=active`.

---

## 5.3. Практика: полный цикл объявления

### 5.3.0. Шаг 0. Что строим

| Что | Адрес | Метод | Кому |
|---|---|---|---|
| «Мои объявления» | `/listings` | GET | Во́шедшим |
| Форма создания | `/listings/create` | GET | Во́шедшим |
| Сохранение | `/listings` | POST | Во́шедшим |
| Страница объявления | `/listings/{slug}` | GET | Всем |
| Форма правки | `/listings/{listing}/edit` | GET | Владельцу |
| Сохранение правки | `/listings/{listing}` | PUT | Владельцу |
| Удаление | `/listings/{listing}` | DELETE | Владельцу |
| Опубликовать | `/listings/{listing}/publish` | POST | Владельцу |
| В архив | `/listings/{listing}/archive` | POST | Владельцу |

План по шагам:

1. маршруты — `Route::resource` и действия статусов;
2. два Form Request'а;
3. контроллер `ListingController`;
4. форма создания с деревом категорий;
5. форма редактирования;
6. страница объявления и кнопки смены статуса;
7. страница «Мои объявления»;
8. ссылки в шапке, стили;
9. проверяем всё руками.

### 5.3.1. Шаг 1. Маршруты

Откройте `routes/web.php` и добавьте после маршрутов категорий:

```php
<?php

use App\Http\Controllers\AuthController;
use App\Http\Controllers\CategoryController;
use App\Http\Controllers\HomeController;
use App\Http\Controllers\ListingController;
use Illuminate\Support\Facades\Route;

Route::get('/', [HomeController::class, 'index'])->name('home');

Route::get('/categories/{category:slug}', [CategoryController::class, 'show'])
    ->name('categories.show');

// Публичная страница объявления: видна всем, адрес — по slug (глава 4).
Route::get('/listings/{listing}', [ListingController::class, 'show'])
    ->name('listings.show');

// Гостям — формы и обработчики регистрации и входа.
Route::middleware('guest')->group(function (): void {
    Route::get('/register', [AuthController::class, 'showRegister'])->name('register');
    Route::post('/register', [AuthController::class, 'register'])->name('register.store');

    Route::get('/login', [AuthController::class, 'showLogin'])->name('login');
    Route::post('/login', [AuthController::class, 'login'])
        ->middleware('throttle:5,1')
        ->name('login.store');
});

// CRUD объявлений и действия статусов — только для вошедших.
Route::middleware('auth')->group(function (): void {
    // Всё, кроме show: его мы объявили выше, отдельным публичным маршрутом.
    Route::resource('listings', ListingController::class)->except(['show']);

    // Переходы статуса — действия, поэтому POST (как выход из аккаунта).
    Route::post('/listings/{listing}/publish', [ListingController::class, 'publish'])
        ->name('listings.publish');
    Route::post('/listings/{listing}/archive', [ListingController::class, 'archive'])
        ->name('listings.archive');
});

// Выход: только POST и только для вошедших.
Route::post('/logout', [AuthController::class, 'logout'])
    ->middleware('auth')
    ->name('logout');
```

Что здесь важно:

- **`show` объявлен отдельно и до `auth`-группы.** Публичная страница
  объявления — для всех, включая гостей. Остальные шесть маршрутов resource —
  за охранником.
- **`except(['show'])`** — остальное resource создаёт полностью: `index`,
  `create`, `store`, `edit`, `update`, `destroy`.
- **Порядок маршрутов не случайен.** Laravel проверяет маршруты сверху вниз.
  Адрес `/listings/create` мог бы «съесться» маршрутом `/listings/{listing}`,
  если бы тот был объявлен раньше — «create» принято за slug. Наш порядок
  (`show` — последним из GET-маршрутов) безопасен... но давайте честно: он
  сработал бы и в другом порядке, Laravel различает статические сегменты и
  параметры. Полагаться на это не стоит — правило простое: **конкретные
  адреса выше, адреса с параметрами ниже.**

Проверьте себя: `php artisan route:list` — найдите в списке семь маршрутов
`listings.*` и убедитесь, что у `listings.show` нет middleware `auth`.

### 5.3.2. Шаг 2. Form Request'ы

Создаём два класса одной командой:

```bash
php artisan make:request StoreListingRequest
php artisan make:request UpdateListingRequest
```

Классы появятся в папке `app/Http/Requests/`. В сгенерированной заготовке
метод `authorize()` возвращает `false` — не забудьте поменять, иначе получите
вечные 403.

**`app/Http/Requests/StoreListingRequest.php`:**

```php
<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

class StoreListingRequest extends FormRequest
{
    // Кто может отправить форму? Маршрут уже стоит за middleware auth,
    // значит пользователь вошёл. Разрешаем всем вошедшим.
    public function authorize(): bool
    {
        return true;
    }

    // Правила переехали сюда из контроллера (теория 5.2.4).
    public function rules(): array
    {
        return [
            // Заголовок: не пустой, не короче 5 и не длиннее 120 символов
            // (длина 120 совпадает с колонкой в миграции).
            'title' => ['required', 'string', 'min:5', 'max:120'],

            // Категория: номер, который реально существует в таблице.
            // exists сам проверит базу — несуществующий номер отклонит.
            'category_id' => ['required', 'integer', 'exists:categories,id'],

            // Цена может быть пустой («Цена не указана»), но если заполнена —
            // это число от нуля. Верхняя граница — вместимость колонки.
            'price' => ['nullable', 'numeric', 'min:0', 'max:99999999'],

            // Описание: не пустое, от 20 символов — слишком короткие
            // описания не помогают покупателю.
            'description' => ['required', 'string', 'min:20', 'max:5000'],
        ];
    }
}
```

**`app/Http/Requests/UpdateListingRequest.php`:**

```php
<?php

namespace App\Http\Requests;

class UpdateListingRequest extends StoreListingRequest
{
    // Правила наследуем от StoreListingRequest: форма та же самая.

    // А вот проверка прав другая: редактировать можно только СВОЁ объявление.
    public function authorize(): bool
    {
        // route('listing') — модель из адреса, Laravel нашёл её
        // до нас (Route Model Binding, глава 4).
        $listing = $this->route('listing');

        return $listing->user_id === $this->user()->id;
    }
}
```

Разбор:

- **Наследование вместо копипасты.** `UpdateListingRequest extends
  StoreListingRequest` — правила `rules()` приехали из родителя, переопределён
  только `authorize()`. Измените правила в родителе — обе формы обновятся
  вместе. Это DRY из главы 4, применённый к классам.
- **`$this->route('listing')`** — Form Request умеет доставать из адреса
  параметры и уже подставленные модели. Имя совпадает с `{listing}` в
  маршруте.
- **`$this->user()`** — вошедший пользователь; внутри Form Request это то же
  самое, что `auth()->user()` в контроллере.
- **Сравнение `user_id` — это авторизация.** Вспомните разделение из главы 3:
  аутентификация — «кто ты» (её сделал middleware `auth`), авторизация —
  «что тебе можно» (вот она, первая в проекте). Своё — можно, чужое — 403.

> **Заглянем вперёд.** Проверка «это моё объявление?» появится в контроллере
> ещё пару раз (для действий со статусами) — и повторение подскажет, что ей
> место в отдельном классе Policy. Так и сделаем в главе 9.

### 5.3.3. Шаг 3. Контроллер ListingController

```bash
php artisan make:controller ListingController
```

**`app/Http/Controllers/ListingController.php`** — сначала основа: список,
создание, просмотр.

```php
<?php

namespace App\Http\Controllers;

use App\Enums\ListingStatus;
use App\Http\Requests\StoreListingRequest;
use App\Http\Requests\UpdateListingRequest;
use App\Models\Category;
use App\Models\Listing;
use Illuminate\Http\RedirectResponse;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Str;
use Illuminate\View\View;

class ListingController extends Controller
{
    // ── «Мои объявления» ────────────────────────────────────

    public function index(): View
    {
        $listings = Listing::query()
            ->where('user_id', Auth::id()) // только мои
            ->with('category')             // категория для таблицы — без N+1
            ->latest('created_at')
            ->get();

        return view('listings.index', ['listings' => $listings]);
    }

    // ── Создание ────────────────────────────────────────────

    public function create(): View
    {
        // Пустая модель: форма отрисуется без старых значений,
        // а шаблон edit сможет пользоваться тем же partial.
        return view('listings.create', [
            'listing' => new Listing(),
            'categories' => $this->categoryTree(),
        ]);
    }

    public function store(StoreListingRequest $request): RedirectResponse
    {
        // validated() — только проверенные поля. user_id, slug и статус
        // в этот список не попадут: их задаём сами, а не берём из формы.
        $data = $request->validated();

        $data['user_id'] = Auth::id();                    // автор — вошедший
        $data['slug'] = $this->makeUniqueSlug($data['title']);
        $data['status'] = ListingStatus::Draft;           // новое — всегда черновик

        $listing = Listing::create($data);

        return redirect()
            ->route('listings.show', $listing)
            ->with('success', 'Черновик создан. Опубликуйте его, когда будете готовы.');
    }

    // ── Просмотр ────────────────────────────────────────────

    public function show(Listing $listing): View
    {
        $isOwner = $listing->user_id === Auth::id();

        // Чужое объявление показываем только в активном статусе.
        // 404, а не 403: не раскрываем, что объявление вообще существует.
        if (! $isOwner && $listing->status !== ListingStatus::Active) {
            abort(404);
        }

        return view('listings.show', [
            'listing' => $listing,
            'isOwner' => $isOwner,
        ]);
    }

    // ── Редактирование ──────────────────────────────────────

    public function edit(Listing $listing): View
    {
        // Право на правку проверяем и здесь: форма edit не имеет
        // своего Form Request — валидировать в ней нечего.
        if ($listing->user_id !== Auth::id()) {
            abort(403);
        }

        return view('listings.edit', [
            'listing' => $listing,
            'categories' => $this->categoryTree(),
        ]);
    }

    public function update(Listing $listing, UpdateListingRequest $request): RedirectResponse
    {
        // authorize() в UpdateListingRequest уже проверил владельца:
        // чужое объявление сюда просто не доедет.
        $listing->update($request->validated());

        return redirect()
            ->route('listings.show', $listing)
            ->with('success', 'Изменения сохранены.');
    }

    // ── Удаление ────────────────────────────────────────────

    public function destroy(Listing $listing): RedirectResponse
    {
        if ($listing->user_id !== Auth::id()) {
            abort(403);
        }

        $listing->delete();

        return redirect()
            ->route('listings.index')
            ->with('success', 'Объявление удалено.');
    }

    // ── Переходы статуса ────────────────────────────────────

    public function publish(Listing $listing): RedirectResponse
    {
        if ($listing->user_id !== Auth::id()) {
            abort(403);
        }

        // Переход разрешён только из черновика (схема 5.2.6).
        if ($listing->status !== ListingStatus::Draft) {
            return back()->with('error', 'Опубликовать можно только черновик.');
        }

        $listing->update([
            'status' => ListingStatus::Active,
            'published_at' => now(), // дата публикации — момент нажатия
        ]);

        return redirect()
            ->route('listings.show', $listing)
            ->with('success', 'Объявление опубликовано!');
    }

    public function archive(Listing $listing): RedirectResponse
    {
        if ($listing->user_id !== Auth::id()) {
            abort(403);
        }

        if ($listing->status !== ListingStatus::Active) {
            return back()->with('error', 'В архив можно отправить только активное объявление.');
        }

        $listing->update(['status' => ListingStatus::Archived]);

        return redirect()
            ->route('listings.show', $listing)
            ->with('success', 'Объявление перемещено в архив.');
    }

    // ── Служебные методы ────────────────────────────────────

    // Дерево категорий для выпадающего списка: корни с детьми,
    // отсортированы — тот же запрос, что в меню (глава 4).
    private function categoryTree(): iterable
    {
        return Category::query()
            ->whereNull('parent_id')
            ->with('children')
            ->orderBy('sort_order')
            ->get();
    }

    // Slug из заголовка + гарантия уникальности (теория 5.2.5).
    private function makeUniqueSlug(string $title): string
    {
        $base = Str::slug($title);
        $slug = $base;
        $attempt = 1;

        // Спрашиваем базу, пока не найдём свободный вариант:
        // velosiped-stels, velosiped-stels-2, velosiped-stels-3...
        while (Listing::query()->where('slug', $slug)->exists()) {
            $attempt++;
            $slug = $base.'-'.$attempt;
        }

        return $slug;
    }
}
```

Разбор ключевых решений:

- **`Auth::id()`** — номер вошедшего пользователя или `null`. Короче, чем
  `auth()->user()->id`, и не падает для гостя.
- **`$data['user_id'] = Auth::id()`** — автор берётся **из сессии**, а не из
  формы. Запомните это место: если бы мы написали
  `$data['user_id'] = $request->user_id`, любой мог бы опубликовать объявление
  от имени другого человека. Данные о том, *кто* действует, приходят из
  сессии; данные о том, *что* он продаёт, — из формы.
- **`Listing::create($data)`** — массовое заполнение безопасно: `$fillable`
  из главы 2 разрешает нужные колонки, а `validated()` не пропустит лишние.
- **`abort(404)` для чужого черновика и `abort(403)` для чужой правки.**
  Разница не случайна. Черновик чужого человека — как несуществующий: мы даже
  не подтверждаем, что он есть (тот же принцип, что единая ошибка входа в
  главе 3). А правка чужого — доказанный запрет: пользователь нашёл адрес
  своего объявления, значит страница есть, просто править её нельзя.
- **Тройное `if ($listing->user_id !== Auth::id())`.** Да, это повторение —
  и оно намеренно оставлено: четыре одинаковые проверки — это сигнал, что
  логика просит собственный класс. В главе 9 соберём проверки в Policy,
  и вы увидите, как код становится короче от появления нового понятия.
- **`with('error', ...)`** — флеш-сообщение об ошибке: покажем его в каркасе
  красной плашкой рядом с зелёной `success` из главы 3.

### 5.3.4. Шаг 4. Форма создания

Форма большая — а форма редактирования будет почти такой же. По правилу DRY
поля выносим в partial, который включают оба шаблона.

Создайте `resources/views/listings/_fields.blade.php`:

```blade
{{-- Поля формы объявления: include из create и edit. --}}
{{-- Ожидает переменные: $listing (модель, возможно пустая), $categories (дерево). --}}

<div class="field">
    <label for="title">Что продаёте?</label>
    <input id="title" name="title" type="text"
           value="{{ old('title', $listing->title) }}" required maxlength="120">
    {{-- old('title', $listing->title): значение из прошлого ввода,
         а если его нет — из модели (для edit это текущий заголовок). --}}
    @error('title') <p class="error">{{ $message }}</p> @enderror
</div>

<div class="field">
    <label for="category_id">Категория</label>
    <select id="category_id" name="category_id" required>
        <option value="" disabled @selected(! old('category_id', $listing->category_id))>
            — выберите категорию —
        </option>
        @foreach ($categories as $root)
            <option value="{{ $root->id }}"
                @selected((string) old('category_id', $listing->category_id) === (string) $root->id)>
                {{ $root->name }}
            </option>
            @foreach ($root->children as $child)
                <option value="{{ $child->id }}"
                    @selected((string) old('category_id', $listing->category_id) === (string) $child->id)>
                    — {{ $child->name }}
                </option>
            @endforeach
        @endforeach
    </select>
    @error('category_id') <p class="error">{{ $message }}</p> @enderror
</div>

<div class="field">
    <label for="price">Цена, ₽ <span class="muted">(оставьте пустым, если не указана)</span></label>
    <input id="price" name="price" type="number" step="0.01" min="0"
           value="{{ old('price', $listing->price) }}">
    @error('price') <p class="error">{{ $message }}</p> @enderror
</div>

<div class="field">
    <label for="description">Описание</label>
    <textarea id="description" name="description" rows="8" required
              minlength="20" maxlength="5000">{{ old('description', $listing->description) }}</textarea>
    @error('description') <p class="error">{{ $message }}</p> @enderror
</div>
```

Три приёма, на которые смотреть:

- **`old('title', $listing->title)`** — второй аргумент `old()` — значение по
  умолчанию. После неудачной валидации покажется введённое; при открытии формы
  правки — текущее значение из базы. Одна строка обслуживает обе формы —
  поэтому мы и передаём в partial всегда модель, даже пустую.
- **Выпадающий список — дерево с отступами.** Корневые категории — без
  отступа, подкатегории — с тире. Значение `option` — `id` категории; именно
  его проверит правило `exists:categories,id`. Если в вашей базе объявления
  висят на корневых категориях — они тоже в списке, ничего не потерялось.
- **`@selected(...)`** — Blade-помощник: печатает атрибут `selected`, если
  условие истинно. Сравниваем **как строки**: `old()` возвращает строки,
  а `category_id` из модели — число; `(string)` снимает каверзу, при которой
  `5 !== '5'` и выбранная категория молча сбрасывалась бы.

Теперь сам шаблон создания — `resources/views/listings/create.blade.php`:

```blade
@extends('layouts.app')

@section('title', 'Новое объявление')

@section('content')
<div class="auth-box form-box">
    <h1>Новое объявление</h1>
    <p class="muted">Сначала появится в черновиках — опубликуете, когда будете готовы.</p>

    <form method="POST" action="{{ route('listings.store') }}">
        @csrf
        @include('listings._fields')
        <button type="submit" class="btn btn-primary">Сохранить черновик</button>
    </form>
</div>
@endsection
```

Обратите внимание: классы `auth-box` (стили формы из главы 3) и `form-box`
(расширим ширину в шаге 8) — переиспользование работает и в CSS.

### 5.3.5. Шаг 5. Форма редактирования

`resources/views/listings/edit.blade.php` — маленький: поля в partial,
обёртка отличается только адресом и HTTP-методом:

```blade
@extends('layouts.app')

@section('title', 'Редактирование: '.$listing->title)

@section('content')
<div class="auth-box form-box">
    <h1>Редактирование</h1>

    {{-- @method('PUT'): HTML-формы умеют только GET/POST, а маршруту
         update нужен PUT. Скрытое поле _method исправляет это (теория 5.2.2). --}}
    <form method="POST" action="{{ route('listings.update', $listing) }}">
        @csrf
        @method('PUT')
        @include('listings._fields')
        <button type="submit" class="btn btn-primary">Сохранить изменения</button>
    </form>
</div>
@endsection
```

Здесь же впервые работает `@method('PUT')` — добавьте директиву и посмотрите
исходный код страницы: в форме появится `<input type="hidden" name="_method"
value="PUT">`. Laravel прочитает это поле и вызовет метод `update`.

Slug и статус в форме нет — и не должен появиться: slug рождается один раз
(5.2.5), статус меняется кнопками-переходами, а не полями формы.

### 5.3.6. Шаг 6. Страница объявления и кнопки владельца

Создайте `resources/views/listings/show.blade.php`:

```blade
@extends('layouts.app')

@section('title', $listing->title)

@section('content')
<article class="listing-page">
    <div class="listing-head">
        <div>
            <h1>{{ $listing->title }}</h1>
            <p class="muted">
                <a href="{{ route('categories.show', $listing->category) }}">
                    {{ $listing->category->name }}
                </a>
                · {{ $listing->user->name }}
                · {{ $listing->created_at->format('d.m.Y') }}
            </p>
        </div>
        <p class="listing-price">
            @if ($listing->price !== null)
                {{ number_format((float) $listing->price, thousands_separator: ' ') }} ₽
            @else
                <em>Цена не указана</em>
            @endif
        </p>
    </div>

    {{-- Панель владельца: гости её не видят --}}
    @if ($isOwner)
        <div class="owner-panel">
            <span class="badge badge-{{ $listing->status->value }}">
                {{ $listing->status->label() }}
            </span>

            @if ($listing->status === \App\Enums\ListingStatus::Draft)
                <form method="POST" action="{{ route('listings.publish', $listing) }}">
                    @csrf
                    <button type="submit" class="btn btn-primary">Опубликовать</button>
                </form>
            @endif

            @if ($listing->status === \App\Enums\ListingStatus::Active)
                <form method="POST" action="{{ route('listings.archive', $listing) }}">
                    @csrf
                    <button type="submit" class="btn">В архив</button>
                </form>
            @endif

            <a href="{{ route('listings.edit', $listing) }}" class="btn">Редактировать</a>

            {{-- Удаление — действие, значит POST. И с подтверждением: --}}
            <form method="POST" action="{{ route('listings.destroy', $listing) }}"
                  onsubmit="return confirm('Удалить объявление безвозвратно?')">
                @csrf
                @method('DELETE')
                <button type="submit" class="btn btn-danger">Удалить</button>
            </form>
        </div>
    @endif

    <div class="listing-description">
        {{ $listing->description }}
    </div>
</article>
@endsection
```

Разбор:

- **Панель владельца целиком за `@if ($isOwner)`.** Гость и чужой человек не
  видят ни статуса, ни кнопок. Но помните: отсутствие кнопки — не защита.
  Реальная защита — проверки в контроллере и в `authorize()`; разметка —
  только удобство для владельца.
- **`badge-{{ $listing->status->value }}`** — имя CSS-класса собирается из
  значения enum: `badge-draft`, `badge-active`, `badge-archived`. Стили —
  в шаге 8.
- **`onsubmit="return confirm(...)"`** — окно «вы уверены?» перед удалением.
  Это вежливость интерфейса, а не защита: настоящую защиту делает проверка
  владельца и POST-метод.
- **`{{ $listing->description }}`** — описание выводится обычным `{{ }}`,
  который экранирует HTML: пользователь, вписавший в описание `<script>`,
  увидит его текстом, а не выполнит. Переносы строк сохранит CSS-свойство
  `white-space: pre-line` — увидите в стилях.

### 5.3.7. Шаг 7. «Мои объявления»

Создайте `resources/views/listings/index.blade.php`:

```blade
@extends('layouts.app')

@section('title', 'Мои объявления')

@section('content')
<div class="page-head">
    <h1>Мои объявления</h1>
    <a href="{{ route('listings.create') }}" class="btn btn-primary">+ Подать объявление</a>
</div>

<div class="table-wrap">
    <table class="table">
        <thead>
            <tr>
                <th>Заголовок</th>
                <th>Категория</th>
                <th>Цена</th>
                <th>Статус</th>
                <th>Создано</th>
            </tr>
        </thead>
        <tbody>
            @forelse ($listings as $listing)
                <tr>
                    <td>
                        <a href="{{ route('listings.show', $listing) }}">
                            {{ $listing->title }}
                        </a>
                    </td>
                    <td>{{ $listing->category->name }}</td>
                    <td>
                        @if ($listing->price !== null)
                            {{ number_format((float) $listing->price, thousands_separator: ' ') }} ₽
                        @else
                            <em>—</em>
                        @endif
                    </td>
                    <td>
                        <span class="badge badge-{{ $listing->status->value }}">
                            {{ $listing->status->label() }}
                        </span>
                    </td>
                    <td>{{ $listing->created_at->format('d.m.Y') }}</td>
                </tr>
            @empty
                <tr><td colspan="5">
                    Пока ничего нет.
                    <a href="{{ route('listings.create') }}">Подайте первое объявление!</a>
                </td></tr>
            @endforelse
        </tbody>
    </table>
</div>
@endsection
```

### 5.3.8. Шаг 8. Шапка и стили

**Шапка.** В `resources/views/layouts/app.blade.php` внутри блока `@auth`
добавьте две ссылки (сразу после имени пользователя):

```blade
@auth
    <span class="nav-user">{{ auth()->user()->name }}</span>
    <a href="{{ route('listings.index') }}">Мои объявления</a>
    <a href="{{ route('listings.create') }}" class="btn btn-primary">+ Подать</a>
    <a href="#">Профиль</a>
    {{-- Выход — кнопкой внутри формы POST, не ссылкой! --}}
    <form method="POST" action="{{ route('logout') }}">
        @csrf
        <button type="submit" class="btn-link">Выйти</button>
    </form>
@endauth
```

Там же, где показывается зелёная плашка `success`, добавьте красную для
ошибок — теперь у нас есть оба флеш-сообщения:

```blade
@if (session('success'))
    <div class="flash" role="status">{{ session('success') }}</div>
@endif
@if (session('error'))
    <div class="flash flash-error" role="alert">{{ session('error') }}</div>
@endif
```

**Стили.** Добавьте в CSS-файл:

```css
/* Формы: расширяем форму из главы 3 */
.form-box { max-width: 640px; }
.field textarea,
.field select {
    width: 100%;
    box-sizing: border-box;
    padding: 8px 12px;
    border: 1px solid #cbd5e1;
    border-radius: 8px;
    font-size: 15px;
    font-family: inherit;
}
.field textarea:focus,
.field select:focus {
    outline: 2px solid #93c5fd;
    border-color: #3b82f6;
}

/* Страница объявления */
.listing-page {
    background: #fff;
    border: 1px solid #e2e8f0;
    border-radius: 12px;
    padding: 24px;
}
.listing-head {
    display: flex;
    justify-content: space-between;
    gap: 24px;
    align-items: flex-start;
}
.listing-head h1 { margin: 0 0 4px; }
.listing-price {
    font-size: 26px;
    font-weight: 700;
    color: #0f3a6d;
    white-space: nowrap;
    margin: 0;
}
.listing-description {
    margin-top: 16px;
    line-height: 1.6;
    white-space: pre-line; /* переносы строк из описания сохраняются */
}
.owner-panel {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    margin-top: 16px;
    padding: 12px;
    background: #f8fafc;
    border: 1px solid #e2e8f0;
    border-radius: 8px;
}

/* Статус-бейджи: имя класса = значение enum */
.badge {
    display: inline-block;
    padding: 2px 10px;
    border-radius: 999px;
    font-size: 12px;
    font-weight: 600;
}
.badge-draft { background: #f1f5f9; color: #475569; }
.badge-moderation { background: #eff6ff; color: #1d4ed8; }
.badge-active { background: #ecfdf5; color: #065f46; }
.badge-archived { background: #fef3c7; color: #92400e; }

/* Кнопки и таблица */
.btn-secondary { background: #f1f5f9; color: #0f3a6d; }
.btn-danger { background: #dc2626; color: #fff; }
.btn-danger:hover { background: #b91c1c; }

.page-head {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 16px;
}
.table-wrap { overflow-x: auto; }
.table {
    width: 100%;
    border-collapse: collapse;
    background: #fff;
    border: 1px solid #e2e8f0;
    border-radius: 12px;
}
.table th, .table td {
    padding: 10px 12px;
    border-bottom: 1px solid #e2e8f0;
    text-align: left;
    font-size: 15px;
}
.table th { background: #f8fafc; font-size: 13px; color: #475569; }
.table a { color: #2563eb; text-decoration: none; }
.table a:hover { text-decoration: underline; }

/* Красное флеш-сообщение */
.flash-error {
    background: #fef2f2;
    border-color: #fecaca;
    color: #991b1b;
}
```

### 5.3.9. Шаг 9. Проверяем всё руками

Пройдите полный цикл:

1. **Охранник.** Выйдите из аккаунта и откройте `/listings/create` — вас
   отправит на `/login`. Это middleware `auth`.
2. **Создание.** Войдите, нажмите «+ Подать», заполните форму **с ошибкой**
   (пустой заголовок, цена «-5», категорию не выбирайте) — все ошибки под
   полями, введённое описание не стёрлось (`old()`).
3. **Успех.** Исправьте и сохраните — попали на страницу черновика с серым
   бейджем «Черновик». Гостю эта страница покажет 404 — проверьте в другом
   окне без входа.
4. **Slug.** В tinker:

   ```bash
   php artisan tinker
   ```

   ```php
   App\Models\Listing::latest('id')->first(['title', 'slug']);
   // заголовок «Велосипед Stels» → slug "velosiped-stels"
   ```

   Создайте второе объявление с тем же заголовком — slug станет
   `velosiped-stels-2`.
5. **Публикация.** Кнопка «Опубликовать» — бейдж зелёный, гость теперь видит
   объявление. Дата `published_at` в базе совпадает с моментом нажатия.
6. **Права.** Зарегистрируйте второго пользователя и попробуйте открыть
   `/listings/{slug}/edit` чужого объявления — **403**. Чужой черновик по
   прямому адресу — **404**.
7. **Правка и удаление.** Отредактируйте своё объявление (адрес не меняется),
   затем создайте лишнее и удалите его — с окном подтверждения.

**Чек-лист главы:**

- [ ] `php artisan route:list` показывает CRUD-набор `listings.*` и два
      POST-маршрута статусов; `listings.show` — без `auth`
- [ ] Гостя с `/listings/create` отправляет на `/login`
- [ ] Ошибки валидации — под полями, введённое не стёрлось
- [ ] Новое объявление — черновик, гостю недоступен (404)
- [ ] «Опубликовать» делает объявление публичным и заполняет `published_at`
- [ ] Slug уникален: второй одноимённый заголовок получил суффикс `-2`
- [ ] Чужая правка — 403, удаление — POST-форма с `@method('DELETE')`
- [ ] «Мои объявления» показывает таблицу с бейджами статусов

---

## 5.4. Подводные камни и Best Practices

1. **`user_id` никогда не приходит из формы.** Автор — это то, что сервер
   знает сам (`Auth::id()`), а не то, что пользователь заявил в поле формы.
   `$request->user_id` в `create()` — дыра, через которую публикуют от чужого
   имени. `validated()` здесь страховка: правила не содержат `user_id` —
   поле не пройдёт.

2. **Статус — тоже не из формы.** В `$fillable` он есть (фабрика им пользуется),
   но в правилах валидации его нет, а меняется он только методами `publish()`
   и `archive()` с проверкой перехода. Форма редактирования статуса не содержит
   вовсе.

3. **`authorize()` возвращает `false` — ждите 403, а не redirect.** Form
   Request отвечает на запрет HTTP-кодом, без вежливой страницы. Для API —
   норма; для сайта — тоже норма, но убедитесь, что пользователи попадают на
   403 только при намеренной подделке, а не «случайно по ссылке». Кнопки
   чужих действий у нас просто не показываются.

4. **Забытый `authorize() = false` из заготовки.** Генератор `make:request`
   создаёт класс с `return false;` — «всем запретить». Забыли поменять —
   получите загадочные 403 на рабочей форме. Если форма «вдруг не работает» —
   первым делом загляните в `authorize()`.

5. **Slug и конкурентность.** Два человека одновременно сохранили заголовок
   «Велосипед»: оба проверили slug — свободен, оба сохранили. База не даст:
   второй получит ошибку unique-индекса и увидит страницу ошибки. Для учебного
   проекта это редкость и приемлемо; в продакшене ловят исключение и повторяют
   генерацию slug ещё раз. Знайте, где лежит эта грабля.

6. **`exists:categories,id` вместо «просто integer».** Проверка «номер есть в
   таблице» дублирует внешний ключ базы — и это не зря: ошибка валидации даёт
   вежливое сообщение на форме, а ошибка внешнего ключа — тяжёлую страницу
   исключения. Валидация для людей, база — последняя линия обороны.

7. **Повторение проверки владельца — звоночек.** Три одинаковых `if` в
   контроллере — это не «ну так вышло», а сигнал: правилу тесно. Знайте этот
   звоночек в лицо — в главе 9 по нему появится Policy, и проверки исчезнут
   из контроллера.

8. **Удаление — всерьёз.** Кнопка с `confirm()` и POST-метод — минимум
   приличия. Настоящая забота о данных — «мягкое» удаление (корзина), ему
   посвящена задача ★★★ в конце главы.

9. **Длина правил = длина колонок.** `max:120` у заголовка — не с потолка:
   столько вмещает колонка `title` из миграции главы 2. Правило, мягче базы,
   даст загадочную ошибку SQL; жёстче — напрасно отрежет длинные заголовки.
   Сверяйте их между собой.

---

## 5.5. Резюме главы

- Освоили **CRUD** и его стандартную раскладку: семь маршрутов `Route::resource`,
  пары «форма + обработчик», имена `listings.*`.
- Познали метод-спуфер **`@method`**: HTML-формы умеют GET/POST, PUT и DELETE
  подставляются скрытым полем.
- Переехали с валидацией в **Form Request**: `authorize()` для прав (первая
  авторизация в проекте — «чужое нельзя»), `rules()` для правил,
  `validated()` для безопасного получения данных.
- Научились делать **slug**: `Str::slug()` + цикл проверки уникальности;
  slug рождается один раз и не меняется при правке.
- Заработали **статусы**: enum + переходы через отдельные POST-маршруты,
  статус-бейджи с классами из значений enum, `published_at` в момент публикации.
- Собрали страницы: форма с деревом категорий (partial `_fields` обслуживает
  создание и правку), страница объявления с панелью владельца, «Мои объявления»
  с таблицей.
- Закрепили привычки: `user_id` и статус — только из кода, 404 для чужих
  черновиков, 403 для чужих правок, повторение проверок — звоночек к Policy.

---

## 5.6. Задачи для самостоятельного выполнения

### Задача 1. Состояние товара в форме ★

В задаче 1 главы 2 вы добавили колонку `condition` (новое / б-у). Пора дать
её пользователю.

1. В `StoreListingRequest` добавьте правило:
   `['required', new ...]`? Не торопитесь с экзотикой — достаточно
   `'in:'`-правила со списком значений enum'а:
   `'in:'.implode(',', array_column(ListingCondition::cases(), 'value'))`.
   (Для новичка: собираем разрешённые значения из enum'а строкой —
   `'in:new,used'`.)
2. Добавьте в partial `_fields` выпадающий список «Состояние» с двумя
   вариантами и `@selected` по образцу категории.
3. В `store()` поле попадёт в `$data` само — `condition` уже должен быть
   в `$fillable` (вы делали это в главе 2).
4. Покажите состояние на странице объявления и в таблице «Моих объявлений».

**Проверьте себя:** подделка формы — отправка `condition=fantastic` —
отклоняется валидацией.

### Задача 2. Вкладки по статусам и возврат из архива ★★

На «Моих объявлениях» с ростом списка хочется фильтр.

1. Над таблицей сделайте ссылки-вкладки: «Все», «Черновики», «Активные»,
   «Архив» — обычные ссылки вида `/listings?status=draft`.
2. В `index()` прочитайте параметр и отфильтруйте:

   ```php
   $status = $request->query('status');
   $statusEnum = $status === null
       ? null
       : ListingStatus::tryFrom($status); // null, если значение неизвестное

   $query = Listing::query()->where('user_id', Auth::id());
   if ($statusEnum !== null) {
       $query->where('status', $statusEnum);
   }
   ```

   `tryFrom()` — безопасный cousin `from()`: неизвестное значение даст `null`,
   а не исключение. Подделайте адрес `?status=hack` — увидите «Все», ничего
   не упадёт.
3. Добавьте переход **archived → draft**: POST-маршрут
   `listings.restore` (имя свободно), метод в контроллере с проверкой
   владельца и текущего статуса, кнопка в панели владельца для архивных.
4. Вкладка активной должна подсвечиваться (класс `active` по текущему
   `?status=`).

**Проверьте себя:** схема переходов из теории 5.2.6 реализована полностью —
из архива вернуться можно, минуя черновик — нельзя.

### Задача 3. Корзина: мягкое удаление ★★★

Сейчас «Удалить» стирает строку навсегда. На настоящих досках удаление
обратимо: вещь лежит в корзине.

1. Миграция: `php artisan make:migration add_deleted_at_to_listings_table`,
   в ней — `$table->softDeletes();` (колонка `deleted_at`, пустая у живых
   строк).
2. В модели `Listing` подключите трейт `SoftDeletes` — с этого момента
   `delete()` будет заполнять `deleted_at`, а все запросы автоматически
   игнорировать «удалённые» строки. Никаких других правок кода не нужно:
   каталог, «Мои объявления», страницы — всё продолжит работать.
3. Страница «Корзина» (`/listings/trash`): список только удалённых —
   `Listing::onlyTrashed()->where('user_id', Auth::id())->get()`.
4. Действия: «Восстановить» (`restore()`) и «Удалить навсегда»
   (`forceDelete()`) — POST-маршруты, проверка владельца, кнопки в корзине.
5. Ссылку «Корзина» добавьте на страницу «Мои объявления».

**Главный подвох задачи:** колонка `slug` уникальна **во всей таблице**,
включая удалённые строки. Пользователь удалит «Велосипед», создаст новый
с тем же заголовком — и цикл `makeUniqueSlug()` увидит... занятый slug,
принадлежащий корзине! Решите: исключать удалённые из проверки
(`where('slug', $slug)->whereNull('deleted_at')`) или оставлять суффиксы.
Сформулируйте, почему ваш вариант честнее, — этот вопрос встретится вам
на собеседованиях.

---

*В следующей главе объявления обретут лица: загрузка фотографий, хранение
файлов, автоматические миниатюры и валидация изображений. Форма создания
из этой главы пополнится полем `type="file"` — и мы разберёмся, почему
загрузка файлов совсем не похожа на приём обычных текстовых полей.*
