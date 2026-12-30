CREATE TABLE `access` (
	`id` text PRIMARY KEY NOT NULL,
	`actor` text NOT NULL,
	`doc` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `actor_idx` ON `access` (`actor`);--> statement-breakpoint
CREATE TABLE `docs` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`owner` text NOT NULL,
	`data` text NOT NULL,
	`rev` integer NOT NULL,
	`updated` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `owner_idx` ON `docs` (`kind`,`owner`);